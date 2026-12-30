import React from 'react'
import { CostTable } from './Cost'
import { Database, Download, ShieldCheck, ExternalLink } from 'lucide-react'
import { useApp } from '../lib/app'
import { useExpt } from './ExptPanel'
import { ARXIV, ARXIV_ID } from '../lib/util'

// Every file the explorer serves, what it holds, how it was made, where its numbers come from, and whose
// terms apply. Licences are stated only where the source states them; otherwise the source's terms page is linked.
const FILES = [
  ['pairs.json', c => `${c.nPairs} systems:`+' CALPHAD labels (v2.1 and variants), COMPASS-9 descriptors, MAGPIE+hull predictions, conformal sets, elemental-midpoint properties', 'build_site_data.py, build_ashby_data.py', ['calphad', 'paper']],
  ['solubility.json', 'terminal solubility curves with every point classified (terminal phase; solvus, transus, miscibility gap, solidus, unresolved, continuous, molten; partner phase), maximum solubilities, melting onsets, intermediate phases; Miedema ΔH, size and electronegativity mismatch', 'build_solubility.py → verify_solubility.py', ['calphad', 'pymatgen']],
  ['windows.json', 'composition windows of every assessed base-solute side: tie-line partner compositions, largest extent of each boundary kind per terminal phase, continuous ranges, and for the phase at half the melting point of the base the solvus maximum, solvus drop, lever-rule fraction of the second phase and the single-phase interval at half the solvus maximum; reference cases for the browser arithmetic', 'build_solubility.py → verify_windows.py', ['calphad', 'magpie']],
  ['freezing.json', 'liquidus, solidus and partition coefficient of the base-rich solid of every assessed base-solute side, tie line by tie line on the isotherms of the grid, with what ends each branch (eutectic, other invariant, pure or congruent end) and the two screening conventions of the site (reference composition of the solute finder, creep flag of the design thread); the freezing range and the Scheil estimate are computed from it in the browser', 'build_freezing.py → verify_freezing.py', ['calphad']],
  ['alloyrecs.json', 'the titanium-alloy records of engmat.json that carry a composition, in atomic fractions, for the designer\'s measured-alloy search; share of the measured multi-principal-element rows above the dilute-alloy threshold', 'build_alloyrecs.py → verify_alloyrecs.py', ['milhdbk', 'tilit', 'borg', 'machaka']],
  ['ashby_compounds.json', 'DFT entries (density, K, G, E, ν, formation energy, own-database hull) with elastic admissibility and plausibility status', 'build_ashby_data.py → verify_ashby_data.py', ['mp', 'jarvis']],
  ['ashby_elements.json', 'tabulated element properties and prices with year and primary source', 'build_ashby_data.py → verify_ashby_data.py', ['pymatgen', 'wiki']],
  ['dft_by_system.json', 'per-system DFT summary: stable compounds (distinct compositions), ground state, elastic reference', 'build_dft_by_system.py', ['mp', 'oqmd', 'jarvis']],
  ['expt.json', ({ ex }) => `literature maximum terminal solubilities (${ex ? ex.meta.goodall.n_values.toLocaleString() : '…'} directed values, with per-system source) and measured formation enthalpies (${ex ? ex.meta.kim.n_with_H : '…'} binary, ${ex ? ex.meta.kim.n_multi : '…'} ternary / quaternary) with uncertainty, method and reference`, 'build_expt_data.py → verify_expt_data.py', ['goodall', 'kim']],
  ['multi.json', 'multicomponent designer inputs: Miedema liquid ΔH_ij (Takeuchi & Inoue 2005), Miracle radii, melting points, valence electron counts, literature rule thresholds, and Python-computed reference alloys', 'build_multi_data.py → verify_multi_data.py', ['matminer']],
  ['mpea.json', ({ mp }) => `${mp ? mp.meta.n_rows.toLocaleString() : '…'} published measurements of multicomponent alloys (composition, observed phases, processing, hardness, strength, ductility, source DOI per row)`, 'build_mpea_data.py → verify_mpea_data.py', ['borg', 'machaka']],
  ['alloyspace.json', ({ as }) => `${as ? `${as.meta.n_systems.toLocaleString()} element systems of 3 or more components (${as.meta.n_measured.toLocaleString()} with measured data)` : '…'}: per-system counts of measured alloys by phase group, glasses, measured ΔH_f, and Materials Project entries and on-hull compounds in every subsystem`, 'build_alloyspace.py → verify_alloyspace.py', ['borg', 'machaka', 'afflerbach', 'schultz', 'kim', 'mp']],
  ['mpcomp.json', ({ as }) => `${as ? as.meta.mp.n_entries.toLocaleString() : '…'} Materials Project entries of 2 to 6 elements, all among the 77 (release ${as ? as.meta.mp.db_version : '…'}): formula, space group, formation energy, energy above MP's hull, theoretical flag`, 'mp_harvest_multi.py, build_alloyspace.py → verify_alloyspace.py', ['mp']],
  ['bmg.json', ({ bg }) => `${bg ? `${bg.meta.n_rows.toLocaleString()} rows (${bg.meta.n_alloys.toLocaleString()} distinct compositions)` : '…'} of measured metallic glasses (glass transition, crystallisation and liquidus temperatures, critical casting thickness, critical cooling rate where given)`, 'build_bmg_data.py → verify_bmg_data.py', ['afflerbach', 'schultz']],
  ['notes.json', 'per-system caveats shown on the system pages: the corrected reading of the Cu–Pd database, labels resting only on ordered states of order–disorder descriptions, and disagreements with the Goodall compilation', 'build_notes.py (from referee2/r2_cupd.py, r2_ord_audit.py, r2_goodall.py)', ['calphad', 'goodall']],
  ['predictions.json', 'ten stored learner × feature-set out-of-fold probability sets and conformal quantiles', 'build_site_data.py', ['paper']],
  ['benchmark.json', 'every number on the Benchmark tab, from the paper result files', 'build_site_data.py', ['paper']],
  ['attribution.json', 'per-system out-of-fold TreeSHAP of the COMPASS-9 model', 'build_site_data.py', ['paper']],
  ['unassessed.json', c => `${c.un ? c.un.meta.n : '…'} binaries without`+' an assessment: class probabilities and conformal sets', 'build_site_data.py', ['paper']],
  ['elements.json', 'per-element MAGPIE / JARVIS descriptors, COMPASS inputs, density, modulus, price', 'build_site_data.py, build_ashby_data.py', ['magpie', 'jarvis', 'pymatgen', 'wiki']],
  ['phasegrid/<pair>.json', 'equilibrium-grid field maps with tie-line ends for the interactive diagrams', 'build_phase.py', ['calphad']],
  ['ternindex.json, terngrid/<A-B-C>.json', 'isothermal sections (600, 800, 1000, 1200 °C; 0.025 grid) of every ternary whose three binaries are assessed, extrapolated from the binary assessments only (no ternary parameters or compounds), with the edge-consistency result, reliability tier, Materials Project stable ternary compounds and measured ternary alloys', 'multicomp/mc_db.py, mc_gate.py, mc_section.py, mc_ternary_batch.py (PARAM Rudra) → build_multicomp_site.py → verify_multicomp_site.py', ['calphad', 'mp', 'borg', 'machaka']],
  ['explore.json', 'composition explorer of the multicomponent designer: atomic weight, density and CO₂ per element for the rule-of-mixtures estimates; hit rates of the Yang-Zhang and Guo rules on the served measured alloys, by row and by distinct composition, with intervals from a bootstrap over element systems; the exploratory ROC comparison of binary-edge weights with Ω, ΔH_mix and δ (folds grouped by element system)', 'scripts/build_explore.py (served files only) → scripts/verify_explore.py --mutate (independent re-derivation; browser arithmetic of src/lib/explore.js against Python on whole grids)', ['calphad', 'paper', 'matminer', 'nuss', 'pymatgen_el', 'magpie', 'borg', 'machaka']],
  ['multieq.json, multigrid/<system>.json', 'equiatomic phase fractions from 600 to 2600 K of every 4-, 5- and 6-element alloy of the 16 elements most used in measured multi-principal-element alloys (binary-only extrapolation)', 'multicomp/mc_multi_batch.py (PARAM Rudra) → build_multicomp_site.py → verify_multicomp_site.py', ['calphad', 'mp']],
  ['mcvalid.json', 'tests of the binary-only extrapolation: phase groups of measured alloys (protocol fixed before scoring, multicomp/LEDGER.md) and liquidus temperatures of measured metallic glasses, with system-clustered bootstrap intervals', 'multicomp/mc_validate_score.py, mc_analysis.py, mc_liquidus_score.py → build_multicomp_site.py', ['calphad', 'borg', 'machaka', 'afflerbach', 'schultz']],
  ['engmat.json', 'engineering materials of the Design pages: steels, aluminium, titanium, nickel/cobalt, magnesium and copper alloys, beryllium, woods and pure elements, each property with value or range, basis (minimum, typical, range, measured, estimate), source and table locator; no ceramics, polymers or foams (no open source has passed the licence check)', 'scripts/build_engmat.py → scripts/verify_engmat.py (licence evidence: docs/DATA_LICENCES_design.md)', ['milhdbk', 'tilit', 'woodhb', 'nuss', 'pymatgen_el']],
  ['machine.json', 'Machine elements page: the 166 best-fit S/N equations of MIL-HDBK-5J (constants, equivalent-stress form, test conditions), the explicit table that maps 23 of them to 26 material records, and the alloying elements the handbook names for each base metal, each with page and quoted sentence. The formulas of the page are in src/lib/machine.js (sources and derivations: docs/MACHINE_ELEMENTS.md)', 'build_machine.py', ['milhdbk']],
  ['cost.json', ({ co }) => `approximate prices: ${co ? co.meta.n_elements : '…'} elements in USD/kg and INR/kg (one USGS Mineral Commodity Summaries 2026 row each, with its form, year and estimate flag; INR at the ${co ? co.meta.fx.year : '…'} mean Federal Reserve H.10 rate) and a raw-material estimate for ${co ? co.meta.n_materials : '…'} engineering materials, each with its tier: mass-fraction-weighted element prices where the record has a composition or MIL-HDBK-5J gives a nominal one (alloy name or sentence), the price of the base metal alone for the other aluminium, magnesium and beryllium records; no estimate for carbon and low-alloy steels (no steel product price in the source). Taken when the explorer was built; current prices vary`, 'scripts/build_cost.py → scripts/verify_cost.py', ['usgs', 'fedh10']],
]
const SRC = {
  milhdbk: ['MIL-HDBK-5J, Metallic Materials and Elements for Aerospace Vehicle Structures (U.S. DoD, 31 January 2003; superseded by MMPDS)', 'U.S. Government work, Distribution Statement A: approved for public release, distribution is unlimited', 'https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/MIL_HDBK_5J_139/'],
  tilit: ['Salvador et al., A compilation of experimental data on the mechanical properties and microstructural features of Ti-alloys (Zenodo, 2021)', 'CC BY 4.0', 'https://doi.org/10.5281/zenodo.5727737'],
  woodhb: ['Forest Products Laboratory, Wood Handbook, FPL-GTR-282 (USDA Forest Service, 2021), chapter 5, Table 5-3a', 'U.S. Government publication with no copyright notice (one chapter author is not a federal employee; see the licence notes in the repository)', 'https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_05_fpl_gtr282.pdf'],
  nuss: ['Nuss and Eckelman, Life cycle assessment of metals: a scientific synthesis, PLoS ONE 9(7), e101298 (2014), Table S38', 'CC BY 4.0', 'https://doi.org/10.1371/journal.pone.0101298'],
  pymatgen_el: ['element properties of this site (ashby_elements.json, pymatgen periodic-table compilation)', 'pymatgen is MIT-licensed', 'https://pymatgen.org'],
  calphad: ['CALPHAD assessments (TDB files) computed with pycalphad', 'the assessment cited on each system page; pycalphad is MIT-licensed', 'https://pycalphad.org'],
  paper: ['the accompanying paper\'s result files', 'cite the paper (below)', null],
  mp: ['Materials Project', 'CC BY 4.0', 'https://next-gen.materialsproject.org/about/terms'],
  oqmd: ['OQMD', 'CC BY 4.0', 'https://oqmd.org/download/'],
  jarvis: ['JARVIS-DFT (NIST)', 'see the JARVIS terms of use', 'https://jarvis.nist.gov/'],
  pymatgen: ['pymatgen periodic table (compiled largely from WebElements)', 'pymatgen is MIT-licensed; see the underlying sources', 'https://pymatgen.org'],
  wiki: ['Wikipedia, "Prices of chemical elements", revision 1387559755 (each row cites its primary source)', 'CC BY-SA 4.0', 'https://en.wikipedia.org/w/index.php?title=Prices_of_chemical_elements&oldid=1387559755'],
  goodall: ['Goodall, Data in Brief 26, 104515 (2019): terminal solid solubility compilation (ASM / Massalski / Okamoto and others, per system)', 'CC BY 4.0', 'https://doi.org/10.1016/j.dib.2019.104515'],
  kim: ['Kim, Meschel, Nash, Chen, Sci. Data 4, 170162 (2017): experimental formation enthalpies', 'CC BY 4.0', 'https://doi.org/10.1038/sdata.2017.162'],
  matminer: ['matminer data tables (Takeuchi & Inoue 2005 Miedema liquid ΔH; MAGPIE MiracleRadius, MeltingT, NValence)', 'matminer licence (BSD-style); values attributed to their original sources', 'https://github.com/hackingmaterials/matminer'],
  borg: ['Borg et al., Sci. Data 7, 430 (2020): MPEA mechanical properties and phases (figshare doi:10.6084/m9.figshare.12642953)', 'CC BY 4.0', 'https://doi.org/10.1038/s41597-020-00768-9'],
  afflerbach: ['Afflerbach et al., Chem. Mater. 34, 2945 (2022): metallic-glass dataset BMG_master V2, sheet BMG_v1.0 (figshare doi:10.6084/m9.figshare.15160197)', 'CC BY 4.0', 'https://doi.org/10.6084/m9.figshare.15160197'],
  schultz: ['Morgan, Schultz, Voyles, Szlufarska, Francis, Afflerbach (2021): metallic-glass dataset, files GB_2_data.csv (composition, Dmax) and full_data.csv (Tg, Tx, Tl; its headers tx, tg, tl are rotated and are read here as Tg, Tl, Tx respectively, a reading the builder and verifier both re-derive from the data) (figshare doi:10.6084/m9.figshare.14171255)', 'CC BY 4.0', 'https://doi.org/10.6084/m9.figshare.14171255'],
  machaka: ['Machaka et al., Data in Brief 38, 107346 (2021): HEA phase dataset (Mendeley Data doi:10.17632/7fhwrgfh2s.3)', 'CC BY 4.0', 'https://doi.org/10.1016/j.dib.2021.107346'],
  usgs: ['U.S. Geological Survey, Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T (approximate prices of cost.json)', 'CC0 1.0 (public domain), per the metadata of the release', 'https://doi.org/10.5066/P1WKQ63T'],
  fedh10: ['Board of Governors of the Federal Reserve System, H.10 Foreign Exchange Rates, series DEXINUS (rupees per U.S. dollar), retrieved from FRED', 'public domain; cite the Board as the source', 'https://www.federalreserve.gov/releases/h10/current/'],
  magpie: ['MAGPIE elemental property tables (Ward et al.)', 'see the MAGPIE repository', 'https://bitbucket.org/wolverton/magpie'],
}

function Stamp({ name, label }) {
  const v = useApp().useLazy(name)
  if (!v) return null
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
      <ShieldCheck size={14} className="shrink-0" style={{ color: v.status === 'PASS' ? '#22c55e' : '#ef4444' }} />
      <b>{label}</b><span className="mono">{v.status}</span><span className="text-[var(--dim)]">{v.mismatches} mismatches · {v.date}</span>
    </div>
  )
}

// raw files behind engmat.json with their sha256 pins (read from the file's own meta block, written by the builder)
function EngmatFiles() {
  const d = useApp().useLazy('engmat')
  if (!d) return <div className="skeleton h-32" role="status" aria-label="Loading" />
  const m = d.meta
  return (
    <div className="card p-4 overflow-x-auto">
      <div className="text-xs font-semibold mb-1">Engineering materials (engmat.json): pinned source files</div>
      <div className="text-[11.5px] text-[var(--dim)] mb-2 max-w-4xl leading-relaxed">{m.n} materials, built {m.built}. Builder scripts/build_engmat.py refuses to run if a source file does not match its sha256; verifier scripts/verify_engmat.py re-reads the same files by a different route. Ceramics ({m.n_ceramic}), float glasses ({m.n_glass}) and polymers ({m.n_polymer}) come from NIST evaluations, a US Army Research Laboratory report and open-access measurements. Not included: carbide and nitride ceramics, other glasses, elastomers, foams and composites (no open, redistributable, machine-readable source has passed the licence check), CO2 values for non-metals, {m.dropped?.mil_table_not_parsed?.n} handbook tables the parser could not read in full, and prices.</div>
      <table className="w-full text-[11.5px]">
        <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">source</th><th className="text-left font-normal">licence</th><th className="text-left font-normal">raw file</th><th className="text-left font-normal">sha256</th></tr></thead>
        <tbody>{Object.entries(m.sources).map(([k, s]) => (
          <tr key={k} className="border-t border-[var(--border)] align-top">
            <td className="py-1.5 pr-3 min-w-[220px]">{s.cite}{s.note ? <div className="text-[10.5px] text-[var(--dim)]">{s.note}</div> : null}</td>
            <td className="py-1.5 pr-3 min-w-[150px]">{s.licence}</td>
            <td className="py-1.5 pr-3 mono text-[10.5px] break-all min-w-[150px]">{s.file}</td>
            <td className="py-1.5 mono text-[10.5px] break-all min-w-[150px]">{s.sha256}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  )
}

export default function DataPage() {
  const { meta, pairs, useLazy } = useApp()
  const un = useLazy('unassessed')
  const mp = useLazy('mpea')
  const bg = useLazy('bmg')
  const as = useLazy('alloyspace')
  const co = useLazy('cost')
  const ex = useExpt()
  const bib = `@misc{akhtar2026compass,
  author = {Akhtar, Md Faiz and Gurao, Nilesh P. and Bhowmick, Somnath},
  title  = {Composition statistics, convex-hull stability and orbital descriptors for binary-alloy phase behaviour: a 970-system CALPHAD-labelled benchmark},
  note   = {Explorer and data: https://akhtar07.github.io/compass-explorer/ (paper commit ${meta?.paper_commit || ''}, built ${meta?.built || ''})},
  year   = {2026},
  eprint = {${ARXIV_ID}},
  archivePrefix = {arXiv},
  primaryClass  = {cond-mat.mtrl-sci},
  url    = {${ARXIV}}
}`
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-5 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Database size={13} className="text-[var(--accent)]" /> Data, provenance and citation</div>
        <div className="text-[13px] leading-relaxed max-w-4xl">Every number in the explorer is generated by a script from a pinned source file; nothing is typed by hand. The files below are the complete data behind the site and can be downloaded directly. Independent verifiers re-derive the values from the raw sources:</div>
        <Stamp name="ashby_verify" label="DFT compounds, element properties, prices (verify_ashby_data.py)" />
        <Stamp name="solubility_verify" label="Solubility curves, their branch classification (re-derived from the served field maps) and classical-rule fields (verify_solubility.py; --mutate)" />
        <Stamp name="windows_verify" label="Composition windows: tie lines and lever rule against the raw grid amounts, second implementation of every derived number, with mutation test (verify_windows.py --mutate)" />
        <Stamp name="freezing_verify" label="Freezing: every liquid-solid tie line against the raw grid with the lever rule, second implementation of the branches and their ends, liquidus and solidus against grid columns, and the browser's Scheil arithmetic against a numerical Python integration and a closed form, with mutation test (verify_freezing.py --mutate)" />
        <Stamp name="thread_verify" label="Design thread: the verify list, the solute-finder counts, the allotrope caveat, the window at a brief's setting and the alloy compare, against an independent Python implementation on constructed and random briefs, with mutation test (scripts/verify_thread.py --mutate)" />
        <Stamp name="alloyrecs_verify" label="Conventional-alloy compositions in atomic fractions, re-read from the Zenodo source formulas and the alloy names (verify_alloyrecs.py --mutate)" />
        <Stamp name="explore_verify" label="Composition explorer: rule hit rates and the edge-weight ROC comparison re-derived without the builder's code, and the browser arithmetic against Python on whole composition grids, with mutation test (scripts/verify_explore.py --mutate)" />
        <Stamp name="mpea_verify" label="Measured multicomponent alloys (verify_mpea_data.py)" />
        <Stamp name="alloyspace_verify" label="Alloy space and Materials Project multinary compounds (verify_alloyspace.py)" />
        <Stamp name="multicomp_verify" label="Binary-extrapolated phase maps and their validation (verify_multicomp_site.py)" />
        <Stamp name="machine_verify" label="Fatigue S/N equations and alloying-element quotes of the Machine elements page, re-read from the handbook PDF by a second parser (scripts/verify_machine_data.py)" />
        <Stamp name="machine_calc_verify" label="Machine-element formulas: independent Python re-implementation against the JavaScript and the worked examples of the sources, with mutation test (scripts/verify_machine.py --mutate)" />
        <Stamp name="engmat_verify" label="Engineering materials of the Design pages, re-read from the source PDFs by word position (scripts/verify_engmat.py)" />
        <Stamp name="cost_verify" label="Approximate prices: every USGS row, unit conversion, compound factor, rupee rate and material estimate (with its tier, alloy-name parse and handbook sentence) re-derived from the raw files, and the browser functions run against it (scripts/verify_cost.py --mutate)" />
        <Stamp name="bmg_verify" label="Measured metallic glasses (verify_bmg_data.py)" />
        <Stamp name="multi_verify" label="Multicomponent designer inputs, checked against matminer YangSolidSolution (verify_multi_data.py)" />
        <Stamp name="expt_verify" label="Handbook solubilities and measured formation enthalpies (verify_expt_data.py)" />
        <Stamp name="benchmark_controls_verify" label="Benchmark controls and reported-structure rows (verify_benchmark_controls.py)" />
      </div>
      <div className="card p-4 overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">file</th><th className="text-left font-normal">contents</th><th className="text-left font-normal">made by</th><th className="text-left font-normal">sources</th></tr></thead>
          <tbody>{FILES.map(([f, c, by, src]) => (
            <tr key={f} className="border-t border-[var(--border)] align-top">
              <td className="py-1.5 pr-3 mono whitespace-nowrap">{f.split(', ').map((x, i) => <React.Fragment key={x}>{i > 0 && ', '}{x.includes('<') ? x : <a className="inline-flex items-center gap-1 text-[var(--accent)]" href={`./data/${x}`} download><Download size={11} />{x}</a>}</React.Fragment>)}</td>
              <td className="py-1.5 pr-3">{typeof c === 'function' ? c({ ex, mp, bg, as, co, nPairs: pairs.length, un }) : c}</td><td className="py-1.5 pr-3 mono text-[11px]">{by}</td>
              <td className="py-1.5 text-[11px]">{src.map(s => SRC[s][0]).join('; ')}</td>
            </tr>))}
          </tbody>
        </table>
      </div>
      <div className="card p-4 overflow-x-auto">
        <div className="text-xs font-semibold mb-2">Sources and their terms</div>
        <table className="w-full text-[12px]"><tbody>{Object.values(SRC).map(([n, l, u]) => (
          <tr key={n} className="border-t border-[var(--border)]"><td className="py-1.5 pr-3">{n}</td><td className="py-1.5 pr-3">{l}</td>
            <td className="py-1.5">{u && <a className="inline-flex items-center gap-1 text-[var(--accent)]" href={u} target="_blank" rel="noreferrer"><ExternalLink size={11} />terms / source</a>}</td></tr>))}
        </tbody></table>
        <div className="text-[11px] text-[var(--dim)] mt-2">Redistributed third-party values remain under their source's terms; attribute the source when you reuse them. The element prices of the older Elements layer (elements.json, ashby_elements.json) derive from Wikipedia text and are shared under CC BY-SA 4.0.</div>
      </div>
      <EngmatFiles />
      <CostTable />
      <div className="card p-4">
        <div className="text-xs font-semibold mb-2">How to cite</div>
        <div className="text-[12px] mb-2">Preprint: <a className="link" href={ARXIV} target="_blank" rel="noreferrer">arXiv:{ARXIV_ID}</a> [cond-mat.mtrl-sci]</div>
        <pre className="mono text-[11px] bg-[var(--panel2)] rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">{bib}</pre>
        <div className="text-[11px] text-[var(--dim)] mt-1">The journal reference will replace the preprint once the paper is published. Source code: github.com/akhtar07/compass-explorer.</div>
      </div>
    </div>
  )
}
