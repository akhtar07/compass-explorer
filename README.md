# COMPASS Explorer

Interactive explorer for the 970-system CALPHAD-labelled binary-alloy benchmark of
*Composition statistics, convex-hull stability and orbital descriptors for binary-alloy
phase behaviour*. Each system carries one or more of four labels (isomorphous / partial /
immiscible / intermetallic) extracted algorithmically from pycalphad equilibrium
calculations of published CALPHAD assessments (labels v2.1), the COMPASS-9 descriptors
(v9), multi-source DFT properties (Materials Project, OQMD, JARVIS) and out-of-fold
model predictions.

Live: https://akhtar07.github.io/compass-explorer/

## What is on the site
- **Search**: one-stop search (element, pair, phase behaviour, property need, formula),
  phase facets, pin-and-compare.
- **System page** (`#/pair/A-B`): an interactive phase diagram drawn from the equilibrium
  grid the labels were read from (hover for phases and tie-line compositions, click to pin,
  °C / K); the CALPHAD labels with their provenance (v1.0 and v1.1 manual readings, 1 / 5 /
  10 at.% thresholds, T_m/2 reading); the out-of-fold XGBoost prediction on MAGPIE + hull
  with a conformal set at a chosen α; the ten stored feature-set runs; per-system TreeSHAP
  attribution of the COMPASS-9 model; nearest systems in COMPASS-9 space; DFT properties.
  Am systems are shown but are outside the 963-system learning set.
- **Periodic table**: classify by element (assessed partners coloured by label, unassessed
  partners hatched and coloured by the model's prediction, with conformal sets), per-element
  leave-one-element-out macro-F1 map, property heatmap; hover an element for its COMPASS
  inputs (aligned levels, radii, electronegativity, group, vacuum offset).
- **Benchmark**: the three pre-specified primary comparisons with Bonferroni intervals,
  the feature-set ladder, per-class and threshold-free metrics, a forest of paired
  differences (cluster and dyadic intervals), live ROC / PR and operating-point explorers,
  calibration, block ablation, label-definition variants, study-bias controls, subsets and
  assessment-year strata, single-database hulls, leave-one-family-out, conformal coverage,
  other learners and the descriptor-correction ladder.
- **Classification map**, **Descriptors**, **Upload**.
- **Design** (engineering-materials selection, first-pass screening only):
  - *Materials chart* (`#/ashby`): log-log property chart of the engineering materials in `engmat.json` (metals, woods,
    pure elements, 20 technical ceramics from NIST evaluations, 3 float glasses, 25 measured polymer grades; points,
    range bars and ellipses, family envelopes, a draggable index line with a pass count), plus the three earlier
    layers at `#/ashby?l=compounds|systems|elements`.
  - *Component designer* (`#/designer?c=beam&k=stiffness&o=mass&m=<id>`): tie, beam, panel, shaft, column, pressure
    vessel or spring; stiffness, strength or fracture constraint; mass, embodied-CO2 (each CO2 value is tagged primary production or supply mix) or material-cost objective (a rough
    raw-material estimate from USGS element prices: composition estimates, and base-metal estimates for aluminium, magnesium and beryllium records, marked and switchable; see `cost.json` below). Materials are ranked by the Ashby performance index evaluated at
    both ends of every property range; overlapping intervals tie; a material lacking a needed property is "not
    assessable", never passed. Schematic 3D view (`three`, loaded only here; static SVG without WebGL or under
    `prefers-reduced-motion`) and an illustrative textbook sizing. Ceramics and glasses carry no yield strength: flexural and
    compressive strength are separate properties, so an index that contains σ lists them as not assessable.
  - *Case studies* (`#/cases`): six presets that open the designer.
  Logic: `src/lib/design.js`; licence evidence and palette check: `docs/DATA_LICENCES_design.md`;
  performance indices, their source and derivations: `docs/DESIGN_INDICES.md`.

## Data (`public/data/`, all generated)
| file | builder | content |
|---|---|---|
| `pairs.json` | `build_site_data.py` | labels v2.1 + variants (v2.0 kept as a provenance row), COMPASS-9 v9, D9–D12 from `../referee2/descriptors/bonding_d912_v2.csv` (428 systems), MAGPIE + hull prediction, conformal set, properties |
| `predictions.json` | `build_site_data.py` | ten stored feature-set runs (4 dp) and conformal quantiles |
| `benchmark.json` | `build_site_data.py` | every Benchmark-tab number, from the paper's result JSONs |
| `attribution.json` | `build_site_data.py` | per-system out-of-fold TreeSHAP (COMPASS-9) and group means |
| `unassessed.json` | `build_site_data.py` | 1315 unassessed binaries: probabilities and conformal sets |
| `meta.json`, `elements.json` | `build_site_data.py` | build stamp; per-element COMPASS inputs |
| `../phasegrid/*.json`, `../phase/*.png` | `build_phase.py` | equilibrium-grid field maps and static renderings |
| `ashby_compounds.json` | `build_ashby_data.py` | one row per MP / JARVIS-DFT entry in the 970 systems (density, K, G, E, ν, Ef, own-DB hull), elastic admissibility filters and plausibility flags, counts in `meta.filters` |
| `ashby_elements.json`, density / modulus / price in `elements.json`, `props` in `pairs.json` | `build_ashby_data.py` | tabulated element properties (pymatgen compilation, units converted), prices parsed from the raw wikitext of a pinned Wikipedia revision in `../data/raw/prices`; cross-check flags |
| `dft_by_system.json` | `../build_dft_by_system.py` | per-system DFT summary; elastic reference taken from `ashby_compounds.json` (run after `build_ashby_data.py`) |
| `ternindex.json`, `terngrid/`, `multieq.json`, `multigrid/`, `mcvalid.json` | `../multicomp/` (see `../multicomp/LEDGER.md`): `mc_ternary_batch.py` and `mc_multi_batch.py` on PARAM Rudra (`PYTHONHASHSEED=0 MC_FALLBACK=1`), `mc_validate_compute.py` + `mc_validate_score.py` + `mc_analysis.py`, `mc_liquidus.py` + `mc_liquidus_score.py`, `mc_screen_summary.py`, `mc_ternary_census.py out/final/ternary_fb`, then `build_multicomp_site.py` | Phase Maps tab: isothermal sections of 5,467 ternaries and equiatomic T scans of 11,257 4-6 element alloys extrapolated from the binary assessments only, with edge-consistency gate, reliability tier, and tests against measured alloys and metallic-glass liquidus temperatures |
| `alloyspace.json`, `mpcomp.json` | `../mp_harvest_multi.py 2,3,4,5,6 n2to6`, then `build_alloyspace.py` | Alloy Space tab: per element system of 3+ components, measured alloys by phase group (rule in the builder docstring), glasses, measured ΔH_f, Materials Project entries and on-hull compounds of every subsystem (one MP release, values as served) |
| `dft_by_system.json`, `property_*.json` | earlier builders | DFT and property layers |

```bash
PY=/home/faiz/softwares/mambaforge3/envs/pafi/bin/python
PAPER_COMMIT=<hash> $PY build_site_data.py   # needs ../referee2 (result JSONs, stored runs)
$PY build_solubility.py                       # needs ../referee3/labels_v21_auto.json
$PY build_notes.py
$PY build_phase.py 32                          # needs ../referee3/grids_v21 and ../referee3/r3_labels.json (reading temperature)
$PY build_ashby_data.py                        # needs ../data/raw (mp, jarvis, prices)
(cd .. && $PY build_dft_by_system.py)
$PY build_alloyspace.py                       # needs ../data/raw/mp/summary_metal_n2to6.json; after the mpea / bmg / expt builders
$PY build_multicomp_site.py                    # needs ../multicomp/out (final runs, validation, liquidus); after build_alloyspace / bmg
$PY verify_ashby_data.py                       # independent re-derivation of every Ashby value; exits 1 on any mismatch
for v in verify_*.py; do $PY $v 32; done        # every layer (verify_core_data.py: labels, D9-D12, sets, ladder, SHAP, reading T)
```
Price layer (approximate; `raw/cost/`, sha256-pinned, fetched by `scripts/fetch_cost_raw.sh`): `$PY -I scripts/build_cost.py` writes
`public/data/cost.json` (USGS Mineral Commodity Summaries 2026 element prices in USD/kg, rupees at the 2025 mean Federal Reserve H.10
rate, raw-material estimates of the engmat records by tier: composition of the record, nominal composition from a MIL-HDBK-5J alloy name or sentence, base-metal price for the other Al, Mg and Be records; it reads `raw/design/milhdbk5j/MIL_HDBK_5J.pdf` with pdftotext); `$PY -I scripts/verify_cost.py [--mutate]` re-derives it
and runs `src/lib/cost.js` through `scripts/cost_harness.mjs`. Run it after `scripts/build_engmat.py`. Sources and rules:
`docs/DATA_LICENCES_design.md`.

Design layer (its own raw directory `raw/design/`, sha256-pinned in the builder):
```bash
bash scripts/fetch_design_raw.sh               # the two PDFs that are too large for git; checks their sha256
$PY -I scripts/build_engmat.py                 # public/data/engmat.json (needs pdftotext)
$PY -I scripts/verify_engmat.py                # re-reads the PDFs by word position; writes engmat_verify.json; exits 1 on any mismatch
```
`build_site_data.py` refuses to run unless the stored runs reproduce the paper's macro-F1.

## Run / deploy
```bash
npm install && npm run dev      # http://localhost:5173
npm run build && npm run preview
```
GitHub Actions builds and publishes `dist/` to GitHub Pages on every push to `main`.

## Navigation
Five top-level groups (`GROUPS` in `src/App.jsx`), each with a sub-tab bar and its own accent stripe: **Binary systems** (Search,
Elements, Map, Upload), **Multicomponent** (Alloy Design, Alloy Space, Phase Maps), **Design** (Materials chart,
Component designer, Case studies), **Model** (Descriptors,
Benchmark) and **Data**. Every page keeps its own route:
`#/`, `#/search?q=Ti`, `#/table`, `#/map`, `#/ashby`, `#/designer`, `#/cases`, `#/descriptors`, `#/benchmark`,
`#/upload`, `#/pair/Ag-Rh`, `#/compare/Ag-Al,Cu-Ni`, `#/maps?s=Co-Cr-Ni`. View state lives in the address, so any
view can be shared: `#/table?a=Ti&b=Al` (element, partner; `m=accuracy|heatmap`), `#/map?x=D13&y=D7&c=stable&hl=Ti`,
`#/maps?v=rel`, `#/maps?v=multi&s=Al-Co-Cr-Fe`, `#/space?e=Co,Cr,Ni`, `#/design?f=CoCrFeNi`.

The landing page (`src/components/Overview.jsx`, shown on Search while no query or filter is set) has guided entry
points, an element atlas (periodic table coloured by the share of each element's assessed binaries carrying a label)
and the systems where the out-of-fold probability is furthest from the CALPHAD label. All of it is computed in the
browser from `pairs.json`, `elements.json`, `dft_by_system.json` and `meta.json`; no number is typed into the source.

Quick jump (`Ctrl K` or `/`) reaches pages, elements, labelled binaries, unassessed binaries (model prediction),
ternaries and 4-6 element alloys (`CoCrNi`, `Co-Cr-Ni`); the ternary and multi-element indexes load only when such a
query is typed. `?` lists the keyboard shortcuts (`g` then a letter = page, `[` `]` sub-tabs, `j` `k` systems, `r`
random system, `y` copy link, `t` theme). Pages other than Search are separate chunks loaded on first visit.
