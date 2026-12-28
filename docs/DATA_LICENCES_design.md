# Licence gate for the Design pages (engmat.json)

Checked first-hand on 2026-12-28. A source is used only if its own licence or terms text, read from the source
itself, allows redistribution. Quoted lines are verbatim. Raw files live in `raw/design/<source>/`; PDFs and
captured licence pages are not committed (see `.gitignore`), their sha256 is listed here and
`scripts/fetch_design_raw.sh` re-downloads the two PDFs the builder reads.

## Verdicts

| Source | Verdict | Evidence |
|---|---|---|
| MIL-HDBK-5J, Metallic Materials and Elements for Aerospace Vehicle Structures (U.S. DoD, 31 January 2003) | USED | Cover page (pdftotext, page 1): "DISTRIBUTION STATEMENT A. Approved for public release; distribution is unlimited." Dated 31 January 2003, superseding MIL-HDBK-5H; superseded by MMPDS. URL https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/download.php?spec=MIL_HDBK_5J.139.pdf (1733 pages). Values are labelled "minimum design allowables (2003, superseded)". |
| Salvador, Maia, da Costa, Escobar, de Oliveira, "A compilation of experimental data on the mechanical properties and microstructural features of Ti-alloys", Zenodo, doi:10.5281/zenodo.5727737 (2021-11-25) | USED | Zenodo record metadata (`raw/design/zenodo_ti/record.json`): licence id "cc-by-4.0". |
| Nuss and Eckelman, PLoS ONE 9(7), e101298 (2014), supplement S1, Table S38 | USED | Article page: "© 2014 Nuss, Eckelman. This is an open-access article distributed under the terms of the Creative Commons Attribution License, which permits unrestricted use, distribution, and reproduction in any medium, provided the original author and source are credited." (links to creativecommons.org/licenses/by/4.0/). |
| USDA Forest Products Laboratory, Wood Handbook, FPL-GTR-282 (2021), chapter 5, Table 5-3a | USED, WITH A CAVEAT | Front matter carries no copyright notice and no explicit public-domain sentence. Citation line: "Forest Products Laboratory. 2021. Wood handbook: wood as an engineering material. General Technical Report FPL-GTR-282. Madison, WI: U.S. Department of Agriculture, Forest Service". Chapter 5 authors: "C. Adam Senalik, Research General Engineer; Benjamin Farber, Research Associate, Mississippi State University" (one author is not a federal employee). Treated as a U.S. Government publication. The FPL site was unreachable on the day, so the PDF was taken from web.archive.org snapshot 20240213203805 of https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_05_fpl_gtr282.pdf. The owner should confirm; `INCLUDE_WOOD = False` in `scripts/build_engmat.py` drops the family. |
| pure elements (this site's `public/data/ashby_elements.json`) | USED | Already served by the site (pymatgen compilation, MIT); see the Data page. Read only, not modified. |
| NIST cryogenic material properties (trc.nist.gov/cryogenics) | NOT USED (ambiguous) | Index page: "These correlations were developed as part of a past NIST Standard Reference Data (SRD) project." nist.gov/oism/copyrights: "With the exception of material marked as copyrighted, information presented on NIST sites are considered public information and may be distributed or copied." NIST SRD statement: the Standard Reference Data Act (15 U.S.C. 290e) "empowers the Secretary of Commerce to secure copyright ... in Standard Reference Data". The pages carry no explicit mark either way. Consequence: thermal conductivity only for pure elements. |
| Fan et al., Sci. Data (2023), doi:10.1038/s41597-022-01911-4; data doi:10.24435/materialscloud:d6-pf | LICENCE PASSES, NOT INGESTED | Materials Cloud record rights: "Creative Commons Attribution 4.0 International"; article CC BY 4.0. The spreadsheet has free-text cells ("5.34±0.07", "295 (200K)") and mixes indentation, J-integral and K_Q tests; it needs curation rules before any value is served. File hashed (below), not parsed into the site. |
| USGS Mineral Commodity Summaries | NOT USED | The USGS copyright page returned HTTP 202 with an empty body on every attempt; the terms were not confirmed first-hand. Consequence: the cost objective is shown disabled. |
| MatWeb, MakeItFrom, Granta / EduPack, ICE database, Cambridge Materials Data Book | NEVER USED | Proprietary or not redistributable; not opened for data. |

## Omitted, and the owner's decisions of 2026-12-28

- Ceramics, polymers, foams, composites: omitted for now (no open, redistributable source of mechanical properties
  has passed the gate). The Materials chart says so under "What is not". The owner intends to add them later; see
  "Adding a family later" below.
- CO2 and cumulative energy demand use primary production from Nuss and Eckelman, Table S38. Each element falls in one
  of four row classes (`meta.nuss_rows[el].kind`): `metal`, a row labelled with the bare element symbol (primary
  production); `routes_primary`, production split by route or dataset with primary routes only, so the TOTAL row is a
  primary value (Bi, Ir, Os, Ru, W); `routes_mixed`, routes that include secondary (recycled) production, so the
  supply-weighted TOTAL row is a supply mix (Ag, Cu, Ni, Pb, Pd, Pt, Rh); `total_only`, only a TOTAL row
  (B, Ba, Ce, Dy, Er, Eu, Gd, Ho, La, Lu, Nd, Pr, Sc, Sm, Sr, Tb, Th, Tm, U, Y, Yb). The last two are tagged `lca: supply_mix` and are NOT called primary production; each value's
  note states its class. Every CO2 / CED value in `engmat.json` carries `lca: primary | supply_mix` (with `mix_w`,
  the mass fraction resting on supply-mix rows, and `mix_els`); an alloy estimated from a base metal or a composition
  inherits the rows of its elements. In the current file 435 values are primary and 41 supply mix
  (27 pure elements). Primary-only values for Cu, Ni, Pb, Ag, Pd, Pt and Rh (re-weighting their primary route
  rows) are a possible follow-up; they would need the source's share column, a stated rule and a verifier. The site
  shows a dashed "supply mix" / "part supply mix" badge in the tooltip, material card, chart table and ranking rows,
  a note under any chart or ranking that uses CO2 or CED, ranks only primary values in the designer's CO2 objective
  unless supply-mix values are included, and names case-study leaders from primary-production values only. The
  verifier classifies every element's rows independently and checks each tag and note against it.
- Cost stays disabled (USGS terms not confirmed first-hand).
- Still open: thermal conductivity of alloys (NIST question above); high-entropy-alloy toughness (Fan et al.:
  licence fine, curation pending); 25 MIL-HDBK-5J design tables the parser could not read completely (listed in
  `engmat.json` meta.dropped) and the two laminate tables of section 7.5 (not metals).

## Raw files (sha256)

```
a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c  milhdbk5j/MIL_HDBK_5J.pdf            (not in git)
724c99666ad364c4bd13022b5b1db09bb391166eace37bd920fee1f8d2d23204  wood_handbook/chapter_05_fpl_gtr282.pdf   (not in git)
e9a4002abf6903751c8f084d4712b881185ea3444dc910fa10ababc1cceb57b7  wood_handbook/front_matter_fpl_gtr282.pdf (not in git, licence evidence)
a8d0c541349444a78fdacb5c3abf616383905281bbd7f166777a03dea3cc7110  zenodo_ti/dax-ti-static.csv
3782b81fd9a066e278f1fd4dfd48e17cb4363b16c4a337b22b669e39c69de5f9  zenodo_ti/record.json
7068c697d699c9472866bbcfab789608298955493c9a25e4f264fbc118bf634a  zenodo_ti/table1-static.md
0aca52620929bf0d71f888fc7ab21d63d6a8a6604ed1050dd193dced4a11cec4  nuss_eckelman/pone.0101298.s001
6aab31f31acdc80f7c379fb8057901e7171de3e3d1a06ae959ad9c07aeb351df  fan_hea/fan_hea_toughness_v3.xlsx        (not in git, not ingested)
```

## Software added

| Package | Version | Licence | Use |
|---|---|---|---|
| three | 0.188.0 | MIT | 3D component view, loaded only when the designer shows it |
| @fontsource-variable/inter | 6.0.1 | SIL OFL 1.1 (LICENSE file in the package) | self-hosted text font; replaces the Google Fonts request |
| @fontsource-variable/jetbrains-mono | 6.0.1 | SIL OFL 1.1 | self-hosted monospace font |

## Performance indices

All fifteen indices were checked first-hand against M. F. Ashby, *Material and Process Selection Charts* (Granta
Design, 2010), Appendix: material indices, and re-derived. The table, the sources and the derivations are in
`docs/DESIGN_INDICES.md`.

## Family colours

Nine categorical slots in fixed order (steel, Al, Ti, Ni/Co, Mg, Cu, Be, wood, element), checked with the dataviz
palette validator in both themes (adjacent pairs, the legend order). Light
`#257de0 #f47230 #00b894 #f2a600 #ee7fac #008a17 #7c376f #6a4ce2 #ec4647` on `#ffffff`: all checks pass, with the
warning that four slots are under 3:1 against the surface ("relief required"). Dark
`#338ced #e76624 #00a888 #d28e05 #e24d8b #0aac23 #8c467e #9887ef #eb6263` on `#121a30`: all checks pass, with the
same warning for the beryllium slot (2.71:1).

The first eight are the validator's documented palette. Beryllium (two handbook tables) is a ninth, plum slot
(OKLCH hue 335) chosen by search so that it clears the validator's floors against every one of the other eight
slots, not only its neighbours: worst pair light ΔE 18.7 normal vision / 17.3 colour-vision-deficient, dark
16.9 / 9.6 (floors 15 and 8). It has its own marker (five-pointed star).

Because of the contrast warnings and because nine hues cannot all be told apart pairwise, every family also has
its own marker shape, a text label on its envelope, and the table below the chart. The four phase-class colours
are not reused.

## Adding a family later (ceramics, polymers, foams, composites)

A family is an id on each material plus one row in three lists: `FAMILIES` in `scripts/build_engmat.py`,
`FAMILIES` in `src/lib/design.js` (label, colour per theme, marker), and the accepted ids in
`scripts/verify_engmat.py`. Charts, legend, designer and tables read the family list; nothing else is keyed to
the present nine. A tenth colour should not be generated: past nine, group families or reuse a hue with a
different marker and say so here.
