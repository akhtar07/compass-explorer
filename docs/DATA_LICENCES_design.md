# Licence gate for the Design pages (engmat.json)

Checked first-hand on 2026-12-28. A source is used only if its own licence or terms text, read from the source
itself, allows redistribution. Quoted lines are verbatim. Raw files live in `raw/design/<source>/`; PDFs and
captured licence pages are not committed (see `.gitignore`), their sha256 is listed here and
`scripts/fetch_design_raw.sh` re-downloads the PDFs the builder reads.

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
| U.S. Geological Survey, Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T (ScienceBase item 69837e43b66b01367d7ec7c7), file `MCS2026_Commodities_Data.csv` | USED (price layer, `cost.json`; checked 2026-12-29) | FGDC metadata of the release (`raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.xml`, access and use constraints): "These data are marked with a Creative Common CC0 1.0 Universal License. These data are in the public domain and do not have any use constraints. Users are advised to read the dataset's metadata thoroughly to understand appropriate use and data limitations." The earlier verdict (NOT USED, 2026-12-28) rested on the USGS copyright page not loading; the terms are now read from the data release itself. Several price series are quoted by USGS from trade publications (named in each row's note); only the annual figures that USGS publishes in this release are used, nothing is taken from those publications. |
| Board of Governors of the Federal Reserve System, H.10 Foreign Exchange Rates, series DEXINUS (Indian rupees per U.S. dollar, daily), downloaded from FRED (Federal Reserve Bank of St. Louis) | USED (rupee conversion of the price layer; checked 2026-12-29) | federalreserve.gov/disclaimer.htm, "Copyright/trademark": "Unless otherwise indicated, information on Board's website is in the public domain and may be copied and distributed without permission. Please cite to the Board as the source of the information." The H.10 page of the Board (federalreserve.gov/releases/h10/current/) prints the same last observations as the FRED file. The FRED series page itself could not be opened by script (connection refused), so the terms are those of the Board, the source of the data; the Board is cited on the site. |
| U.S. Census Bureau, "U.S. Imports for Consumption of Steel Products", FT-900A Supplement, final report for December 2025 (release CB 26-33, 19 February 2026): spreadsheets `steelf-excel_2512.zip` (Exhibits 1, 1a, 1b, 1c) and printed report `steelf_2512.pdf`, from census.gov/foreign-trade/Press-Release/steel/ | USED (steel product prices of the price layer, `cost.json` `meta.products`; checked 2026-12-29) | A work of the U.S. Government (17 U.S.C. 105: no copyright in the United States). Census Bureau Data Stewardship policy DS027, p. 8 (www2.census.gov/foia/ds_policies/ds027.pdf): "Data/works created by Census Bureau employees generally are not subject to copyright protection within the United States. Census Bureau data or other works may be subject to copyright protection in foreign countries." census.gov/about/policies/citation.html: "Data users who create their own estimates using data from disseminated tables and other data should cite the Census Bureau as the source of the original data only." The Bureau is cited on the site. Valuation, from the Bureau's trade definitions (census.gov/foreign-trade/reference/definitions) and the record layout of the release (stlstruc.txt: "Customs value (in dollars)"): "Customs Value ... is generally defined as the price actually paid or payable for merchandise when sold for exportation to the United States, excluding U.S. import duties, freight, insurance, and other charges incurred in bringing the merchandise to the United States." The foreign-copyright caveat of DS027 is noted for the owner. USGS was checked first and has no dollar value: MCS 2026 prints only a producer price index, and the Minerals Yearbook 2023 iron and steel tables (advance release, myb1-2023-feste-ert.xlsx, Tables 1 to 6) give trade quantities only, from the American Iron and Steel Institute. |
| MatWeb, MakeItFrom, Granta / EduPack, ICE database, Cambridge Materials Data Book | NEVER USED | Proprietary or not redistributable; not opened for data. |

## Ceramics, glasses and polymers (gate of 2026-12-28, second pass)

Same rule as above; every quoted line was read in the file or page named. "Born-digital" matters because no OCR
tool is available: an image scan cannot be read by a builder and re-read by a verifier.

| Source | Verdict | Evidence |
|---|---|---|
| R. G. Munro, "Analytical representations of elastic moduli data with simultaneous dependence on temperature and porosity", J. Res. NIST 109, 497-503 (2004), Table 1 | USED (19 oxide ceramics: density, E, estimated G) | PubMed Central page of the article (https://pmc.ncbi.nlm.nih.gov/articles/PMC4849566/): "The Journal of Research of the National Institute of Standards and Technology is a publication of the U.S. Government. The papers are in the public domain and are not subject to copyright in the United States." NIST's journal page (https://www.nist.gov/nist-research-library/journal-research-nist/about-journal): "Papers published in the Journal of Research of NIST are not subject to copyright in the U.S." File: https://nvlpubs.nist.gov/nistpubs/jres/109/5/j95mun.pdf (born-digital). |
| R. G. Munro, "Material properties of titanium diboride", J. Res. NIST 105, 709-720 (2000), Table 1 | USED (TiB2: density, E, G, flexural and compressive strength, K_Ic, thermal conductivity) | Same statement on https://pmc.ncbi.nlm.nih.gov/articles/PMC4872694/. File: https://nvlpubs.nist.gov/nistpubs/jres/105/5/j55mun.pdf (born-digital). |
| A. Cachiaras, L. Gilde, J. J. Swab, P. J. Patel, G. D. Quinn, "Soda-lime-silicate float glass: a property comparison", US Army Research Laboratory, ARL-TR-8187 (October 2017), Table 1 | USED, WITH A CAVEAT (3 float glasses) | Cover page and every page footer: "Approved for public release; distribution is unlimited." Caveat: the acknowledgments say one author was a high-school capstone student and one an ORISE research participant at ARL, so not every author is a federal employee; the report is an ARL technical report released without restriction, the same basis on which MIL-HDBK-5J is used. apps.dtic.mil refused automated requests on the day, so the PDF is the web.archive.org snapshot 20250202095349 of https://apps.dtic.mil/sti/tr/pdf/AD1041517.pdf. The strength rows of Table 1 are headed "GPa"; the text of the report gives such strengths in MPa ("249 ± 58 MPa for air and 143 ± 31 MPa for tin"), so they are read as MPa and each value says so. `INCLUDE_CERAMICS = False` drops ceramics and glasses together. |
| A. Gaarud et al., "Fracture toughness, radiation hardness, and processibility of polymers for superconducting magnets", Polymers 16, 1287 (2024), doi:10.3390/polym16091287, Tables 1 and 2 | USED (7 epoxy systems, PMMA, PC) | `<license>` element of the PubMed Central JATS file (`raw/design/pmc_polymers/PMC11085349.xml`): "Licensee MDPI, Basel, Switzerland. This article is an open access article distributed under the terms and conditions of the Creative Commons Attribution (CC BY) license (https://creativecommons.org/licenses/by/4.0/)." The authors' own measurements (CERN polymer laboratory and Polymer Service GmbH Merseburg). |
| J. Germann, T. Bensing, M. Moneke, "Correlation between scratch behavior and tensile properties in injection molded and extruded polymers", Polymers 14, 1016 (2022), doi:10.3390/polym14051016, Table 1 | USED (PE, PMMA, POM, PP, PS; no density) | Same CC BY 4.0 statement in `PMC8912691.xml`. Own ISO 527 tests on named grades. |
| V. Danilov et al., "Commercial technical polymers: relations between structure and thermal properties", Polymers 18, 2972 (2026), doi:10.3390/polym18232972, Tables 1, 3, 7 | USED (10 polymers: density, thermal conductivity) | `<license>` element of `PMC13861945.xml`: "This article is an open access article distributed under the terms and conditions of the Creative Commons Attribution (CC BY) license." with the link https://creativecommons.org/licenses/by/4.0/. Only the "Experiment" columns are read; the "Ref." columns hold literature values and are not served. Several rods are of unstated grade (stated on each record); a measured conductivity more than 25 % from the literature value printed beside it carries a flag (LDPE). |
| NIST, Report of Investigation, Reference Material 8456, Ultra High Molecular Weight Polyethylene (12 June 2012), Table 1 | USED, WITH A CAVEAT (UHMWPE: E, yield and tensile strength) | A NIST-issued document signed by two NIST division chiefs, with no copyright notice. https://www.nist.gov/open/license: "Data/works created by NIST employees that are not covered by the Standard Reference Data Act are subject to 17 U.S.C. §105 and generally are not subject to copyright protection within the United States." A Reference Material report is not Standard Reference Data. Caveat: the report says "Testing services were provided by F.C. Eichmiller of the American Dental Association Health Foundation Paffenbarger Research Center located in the NIST Polymers Division", under the direction of J. A. Tesk of NIST. The density in its Table 2 was "provided by R.K. Wilhelm of Poly Hi Solidur, Inc." (manufacturer information) and is NOT used. The owner should confirm; removing the block marked (4) in the polymer section of the builder drops it. |
| NIST Structural Ceramics Database, SRD 30 (srdata.nist.gov/CeramicDataPortal), incl. its property summaries for sintered alumina and sintered SiC | NOT USED (copyright) | Page footer of https://srdata.nist.gov/CeramicDataPortal/Pds: "All contents © 2026 by the U. S. Department of Commerce on behalf of the United States of America. All rights reserved." It is Standard Reference Data (15 U.S.C. 290e). This is the richest single source for alumina and SiC; using it needs a licence or written permission from NIST SRD (data@nist.gov). |
| NISTIR 6853 (Munro 2002, elastic moduli of oxide ceramics) and NISTIR 6153 (Munro, Freiman, Baker 1998, fracture toughness of brittle materials); J. Res. NIST 97, 579 (1992) | LICENCE PASSES, NOT INGESTED | NIST reports (17 U.S.C. 105), but the files at nvlpubs.nist.gov are Internet Archive image scans whose text layer is unusable (rotated tables read as noise). They need OCR and a second, independent reading. |
| MIL-HDBK-755 (Plastic material properties for engineering design, 1991) and MIL-HDBK-700A (Plastics) | LICENCE PASSES, NOT INGESTED | Cover of MIL-HDBK-755 (read from the page image): "DISTRIBUTION STATEMENT A. Approved for public release; distribution is unlimited." Both everyspec.com files are image scans without a text layer, and MIL-HDBK-755 is mostly about test methods, not a table of properties. |
| NASA/TM-2003-212224 (Choi et al., two silicon nitrides, Table I); NASA/TM-2015-218847 (glass K_Ic table); NASA TMs by J. A. Salem on AlON (TM-2017-219165), sapphire (TM-2006-214023) and fused silica | NOT INGESTED (licence unclear or partial data) | NTRS marks them "public use permitted", but the first two have contractor first authors or reproduce a table from a copyrighted journal paper, so they are not plainly works of federal employees. The Salem reports (sole author, NASA Glenn) are federal works but give K_Ic and slow-crack-growth data without density or strength in one table. Candidates for a later pass. |
| Swab, Tice, Wereszczak, Kraft, J. Am. Ceram. Soc. 98, 607 (2015), accepted manuscript OSTI 1286775 (K_Ic of 11 commercial ceramics) | NOT USED (licence not confirmed) | No licence or distribution statement in the file; published in a copyrighted journal; one author is a DOE contractor. The best open-looking K_Ic table for alumina, SiC, Si3N4, B4C found. |
| ORNL/TM-2009/234 and Wereszczak and Anderson (OSTI 1185520) | NOT USED | DOE contractor works (UT-Battelle): "The United States Government retains ... a nonexclusive, paid-up, irrevocable, worldwide license", which is a licence to the Government, not to the public. |
| Posen et al., Environ. Res. Lett. 12, 034024 (2017), Table 1 (cradle-to-gate GHG of HDPE, LDPE, LLDPE, PP, PET, PS, PVC) | LICENCE PASSES, NOT INGESTED | Page 1: "Original content from this work may be used under the terms of the Creative Commons Attribution 3.0 licence." Modelled US averages for a resin type, not for the measured grades served here, and no served polymer has both a matching resin type and the density and modulus a CO2 index needs. So polymers, ceramics and glasses carry NO CO2 or CED value (Nuss and Eckelman cover metals only), and the site says so. |
| Kim et al., ANL/ESIA-24/3 (Argonne, 2024), plastics life-cycle datasets | NOT USED | DOE contractor report; no public-domain or CC statement. |
| Other CC BY articles checked for polymers (Polymers 18, 1658; Materials 15, 6453; Pharmaceuticals 18, 1869) | NOT USED | Licence fine; one prints an implausible strength (184 MPa for polypropylene), one does not name the polymer types or the test standard, one reports true stress only. |
| Wikipedia and other CC BY-SA sources | NOT OPENED | Left to the owner's decision. It was not the only option for either class, so nothing was stopped. |

## Omitted, and the owner's decisions of 2026-12-28

- Ceramics, glasses and polymers were added on 2026-12-28 (table above). Still omitted: carbide and nitride
  ceramics, strengths of the oxide ceramics, glasses other than soda-lime-silicate float glass, elastomers, foams
  and composites; and CO2 / CED for every non-metal. The Materials chart says so under "What is not".
- Brittle strength: a ceramic or glass carries no `sy`. Flexural strength is `mor`, compressive strength `sc`; no
  index uses them (see `docs/DESIGN_INDICES.md`, "Brittle materials"). The verifier fails if a material of the
  `ceramic` family carries `sy` or `uts`, or if a ceramic or polymer carries a CO2 value.
- New basis `evaluated`: a trend value or fit parameter from a NIST critical evaluation (not one measurement, not a
  handbook typical value). The oxide values are for the fully dense body at 0 °C; real sintered parts are porous
  and less stiff, which each value's note states.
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
- Cost (added 2026-12-29, owner decision: approximate cost is shown, "just for the designer to think"). `scripts/build_cost.py` writes
  `public/data/cost.json`; `scripts/verify_cost.py [--mutate]` re-derives it. Element prices are the 2025 rows (USGS estimates; the
  latest year with a number where 2025 is NA) of the USGS release, converted to USD/kg with exact unit factors and shown at two
  significant figures. 60 elements are priced (57 of the 69 elements of the phase data; no price: Am, Ba, Ca, K, Na, Np, Os, Pu, Sr, Th, Tm, U).
  36 are prices of the element itself (Mg, Al, Si, S, Sc, Ti, Cr, Co, Ni, Cu, Zn, Ga, Ge, As, Se, Y, Zr, Ru, Rh, Pd, Ag, Cd, In, Sn, Sb, Te, I, Hf, Re, Ir, Pt, Au, Hg, Tl, Pb, Bi). The rest carry the Estimate badge and name their form:
  18 are a compound or concentrate price divided by the mass fraction of the element in the stated formula, atomic masses from
  `elements.json` (Li from Li2CO3, V from V2O5, Mn contained in ore, La from La2O3, Ce from CeO2, Pr from Pr6O11, Nd from Nd2O3, Sm from Sm2O3, Eu from Eu2O3, Gd from Gd2O3, Tb from Tb4O7, Dy from Dy2O3, Ho from Ho2O3, Er from Er2O3, Yb from Yb2O3, Lu from Lu2O3, Ta from Ta2O5, W from WO3); these understate the metal.
  The oxide formulas are an assumption of this site (the release says only "oxide"). 4 are prices USGS prints for another product form, used
  unchanged: Be (per kg of beryllium contained in beryllium-copper master alloy), Fe (No. 1 heavy melting steel scrap; USGS has no
  iron-metal price), Nb (ferroniobium by gross weight; the niobium content is not in the release, so no conversion), Mo (molybdic oxide
  price as printed; the table does not say whether per kg of oxide or of contained molybdenum). 2 are 1 gram ampoule prices (Rb, Cs).
  Where a chapter lists several series for the metal the first (the U.S. market price) is used and the others are kept as `alt`
  (the two magnesium series differ by a factor of about three). Ores of unstated grade and fertilizer or chemical commodities are
  not converted (reasons in `meta.absent_why`); an element without a row is absent, never filled.
  Rupees: one rate, the mean of the 250 daily H.10 observations of 2025 (87.15 INR per USD; latest observation in the
  file 92.84 on 2026-12-24). Material estimate = sum of mass fraction x element price for the 379 records of `engmat.json` that
  carry a composition (pure elements, the Ti-alloy literature records, MIL-HDBK-5J titanium grades with nominal composition from the
  alloy name): 368 have an estimate, the rest contain only unpriced elements. It is labelled "raw-material estimate: element prices only, excludes melting, alloying, processing, scrap and margin" (two exceptions, both below: the product tier has its own label, `meta.label_product`, and a steel whose iron balance is priced as carbon steel has `meta.label_steel`).
  These are tier `comp`. A composition with an unpriced element shows a lower bound and is not ranked.
  Steels, aluminium and other handbook alloys (added 2026-12-29, owner request "add cost for steels and aluminium alloys too"): the
  MIL-HDBK-5J metal records without a composition get an estimate in this order of preference, each labelled with its tier
  (`cost.json` `materials[id].tier`, labels in `meta.tiers`); no composition is typed in and no other source is used:
  - tier `name` (18 records): the alloy name printed in the handbook encodes nominal wt.%. Element chains (9Ni-4Co-0.20C,
    9Ni-4Co-0.30C, 5Cr-Mo-V) and the precipitation-hardening stainless pattern (17-4PH, 15-5PH, 17-7PH: first number Cr, second Ni;
    PH13-8Mo, PH15-7Mo: Cr, Ni, Mo named without an amount). Other designations (AISI 4130, 2024, AZ31B, Custom 455, A-286,
    MP35N) are not compositions and are not turned into numbers.
  - tier `text` (8 records): a sentence of the handbook states the nominal composition; the PDF page and the sentence are stored:
    AF1410 (PDF p. 145: 14 Co, 10 Ni, 2 Cr, 1 Mo, 0.15 C), Type 301 (p. 274: 17 Cr, 7 Ni), 2026 (p. 454: 4.0 Cu, 1.3 Mg, 0.60 Mn),
    C17200 copper beryllium (p. 1192: 1.90 Be; the sentence covers the whole of section 7.3.2). Sentences with a range or a limit
    (the 18 Ni maraging steels, "less than", "more than") are not used. The handbook prints no composition tables.
  - Rules of both: balance = the metal of the handbook chapter; only the named elements are priced (17-4PH also contains Cu and Nb,
    which the name does not give, so the figure is slightly low); carbon in a steel stays in the iron balance (the steel scrap that
    stands in for iron already contains carbon, and carbon has no price row); an element named without an amount stays in the balance
    and makes the estimate a lower bound (6 records: 5Cr-Mo-V, PH13-8Mo, PH15-7Mo), shown with "≥" and not ranked. The iron balance
    of a steel is priced as carbon steel (see "Steel product price" below), not as scrap; iron anywhere else keeps the scrap price.
  - tier `base` (103 records: 92 aluminium, 9 magnesium, 2 beryllium): no composition in the sources held, so the price of the base
    metal alone, labelled "base-metal estimate: alloying additions not priced" and marked "base metal only" wherever it is shown or
    ranked. It is too low where the additions are dearer than the base metal and slightly too high where they are cheaper (Zn and Si
    are cheaper than Al in the USGS rows). The additions the handbook NAMES in the first sentence of the alloy's section ("2090 is
    an Al-Cu-Li alloy", "magnesium-base alloy containing aluminum and zinc"; no amounts) are listed with the estimate; when one is
    more than 10 times dearer than the base metal (Li or Ag in 2090, 2297, A201.0, QE22A) the figure is only a lower bound and is
    not ranked. The factor 10 is a rule of this site: one percent of such an addition moves the figure by more than ten percent.
    The designer and the chart have a switch "include base-metal estimates" (on by default).
  - tier `product` (13 records; added 2026-12-29, owner request "a dollar price for plain carbon and low-alloy steels"): the 9
    carbon and low-alloy steel tables of handbook sections 2.2 and 2.3 and the 4 D6AC fracture records. **Steel product price** =
    unit value of U.S. imports for consumption in 2025 from the Census FT-900A final report for December 2025, annual column
    "2025 Final": Customs value (thousand dollars) divided by quantity (metric tons) of the row "Total Selected Commodities" less the
    two semifinished rows ("Ingots And Steel For Castings", "Blooms, Billets And Slabs"; a designer buys bar, plate or sheet, not slab).
    Carbon steels (section 2.2, "CARBON STEELS"): Exhibit 1c "Carbon (Non-Alloy) Steel Products", cells J15 and K15 less rows 17 and 18:
    13,729,280 thousand dollars / 13,450,121 t = 1.0208 USD/kg, shown as 1 USD/kg and 89 INR/kg (with semifinished products 0.9191).
    Low-alloy steels (section 2.3, "LOW-ALLOY STEELS (AISI GRADES AND PROPRIETARY GRADES)"): Exhibit 1a "Alloy Steel Products", the same cells:
    4,239,295 thousand dollars / 2,695,213 t = 1.5729 USD/kg, shown as 1.6 USD/kg and 140 INR/kg (with semifinished products 1.1538).
    The builder asserts that Exhibits 1a + 1b + 1c add up to Exhibit 1 exactly, so "alloy" here is every alloy steel other than
    stainless. It is the Census trade class, which also holds tool steel (a row of Exhibit 1a); it is not the AISI
    low-alloy class and is labelled as what it is. Limits, all shown with the value: a trade average over every grade and product
    form, not a mill quote for 4340 bar; Customs value excludes U.S. import duties, freight and insurance,
    so it sits below what a U.S. buyer paid; unlike the element-price tiers it includes steelmaking and rolling. Placement: a `mil:`
    record by its table number (2.2.x, 2.3.x); a fracture record of Table 2.1.2.1.3 by the section the alloy index of Appendix B
    gives for its designation (D6AC: 2.3.1, PDF p. 1702). AerMet 100 (2.5.3) and Custom 465 (2.6.5) are therefore not priced.
    **Iron balance of a steel** (decision of 2026-12-29): in the `name` and `text` tiers of the steel chapter the balance is priced at
    the carbon steel product price (1.0208 USD/kg) instead of the scrap price (0.319): the base of a steel is steel, and
    otherwise a low-alloy steel at a product price would rank dearer than 5Cr-Mo-V or 17-4PH built on scrap iron. This raised 20
    estimates (17-4PH 3.1 to 3.6 USD/kg, 15-5PH 3.0 to 3.5, 17-7PH and Type 301 3.5 to 4.0, 9Ni-4Co 3.5 to 4.1, AF1410 9.0 to 9.5;
    lower bounds PH13-8Mo 3.1 to 3.7, PH15-7Mo 3.2 to 3.8, 5Cr-Mo-V 0.95 to 1.6). The element iron keeps the USGS scrap price:
    `elements.Fe`, the pure-iron record, iron as an addition to another base metal, and every free composition (designer, Explore).
  - no estimate, with the reason stored (`meta.none_why`): 12 steels (AM-350, AM-355, Custom 450/455/465, AerMet 100), the 20
    heat-resistant and Co-Ni alloys and the 2 manganese bronzes (no composition in the sources held, and Cr, Ni, Co or Zn decide
    their cost). Woods, ceramics and polymers have no element composition.
  Explore compositions (added 2026-12-29): the grid has a `cost` column = sum of mass fraction x `usd_kg_raw` of the elements
  (`src/lib/explore.js`), shown at two significant figures in USD and INR; a composition with an element that has no price has no
  value (not a lower bound), counts as not assessable under a cost range and is left out of a Pareto set. Iron is at the scrap
  price there. `scripts/verify_explore.py` recomputes the column and compares it with the designer's `mixCost`.
  `scripts/verify_cost.py` decides every tier again from a second extraction of the PDF (reading-order mode, token walks instead of
  the builder's regular expressions) and from its own name scanner. The steel product prices are re-derived from the printed
  report (the builder reads the spreadsheets), the named cells are read back from the sheet XML, and the section of a fracture
  record from the specification index of Appendix B (the builder uses the alloy index).
  This is a second price source on the site: the older Elements layer of the Materials chart, the pair compare table and the
  natural-language selector still use the Wikipedia snapshot (`Price_USD_kg`, CC BY-SA 4.0), which is unchanged.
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
f58943ef8497dd04bd2d62f64213c8dadb66609dbdc6e4a1f54ab260cfe66ab7  nist_jres/jres109_497_munro_oxides.pdf     (not in git)
ad7f2932b71c70a5eecd298bca192bde8678d4c2dfaedbadfdf83259608b62c1  nist_jres/jres105_709_munro_tib2.pdf       (not in git)
6bf51c4163f02fa36e9805e5885c24b5a6aece36f618f8767729822e56622f9e  arl_tr_8187/ARL-TR-8187.pdf                (not in git)
edbc80ec03b7f0371971920e033c4e00ffbd3b514c3b06ee21ae612aa2334b44  nist_rm8456/RM8456_report_of_investigation.pdf (not in git)
dffd19d2015c9fd82d055ef4ff80840dee921b429b4f9f978cdc0f477f6766dd  pmc_polymers/PMC11085349.xml
b97840a72ea3caf8f412a4761e90ae6ec4bb979f2e504cb9fc2df54aa2b9fe2e  pmc_polymers/PMC8912691.xml
6fa1989d237a257f3d0e0f7583222030840a9fe2806443dbd3bcc09a28b384d5  pmc_polymers/PMC13861945.xml
```

Price layer, `raw/cost/` (not in git; `scripts/fetch_cost_raw.sh` downloads and checks them):

```
582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5  usgs_mcs2026/MCS2026_Commodities_Data.csv
0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a  usgs_mcs2026/MCS2026_Commodities_Data.xml   (FGDC metadata, licence evidence)
fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c  fred/DEXINUS_2025-01-01_2026-12-24.csv      (fixed end date, so the download is reproducible)
ceb038fb4dc9173e610665b498db3796759811783235a7f92898a3fe129d55ce  census_ft900a/steelf-excel_2512.zip         (FT-900A December 2025 final, exhibit spreadsheets; read by the builder)
8184c28cad27dd02c84f807733aee0506966f27c046359abe485ddfcc07d6832  census_ft900a/steelf_2512.pdf               (the same report as printed; read by the verifier)
ce11f92f99d636b9a096b704bdf717112d724132f74bf8a9ec2a69b6ca6716c5  census_ft900a/census_ds027_policy.pdf   (licence evidence, captured 2026-12-29)
4c0f466b764d2c45310cf5f3cce1261777a351cb6d79f53242bae735afebcacd  census_ft900a/census_trade_definitions.html   (valuation definitions, captured 2026-12-29)
8c8e52a641746c010f1438a09f81e4b217ea6a624bdb5164df9844c766405c4b  terms/federalreserve_disclaimer.html        (licence evidence, captured 2026-12-29)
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

### The two slots added for ceramics and polymers (2026-12-28)

Ceramics and glasses share one family and one slot, brown, light `#884a03` / dark `#945617`, marker pentagon;
polymers take navy, light `#024e9a` / dark `#195daa`, marker bow-tie. Both were found by a search over OKLCH hue,
chroma and lightness for colours that clear the validator's floors against EVERY other slot in both themes (the
test used for beryllium), with lightness and chroma inside the validator's band. Worst pair of each new slot against
the other ten (OKLab ΔE × 100, normal vision / colour-vision-deficient; floors 15 and 6, target 8):

| slot | light | dark |
|---|---|---|
| brown (ceramics and glasses) | 15.7 (vs plum) / 6.9 (vs green) | 15.6 (vs plum) / 10.8 (vs orange) |
| navy (polymers) | 16.0 (vs violet) / 7.5 (vs plum) | 15.8 (vs blue) / 7.4 (vs plum) |

So both pass the normal-vision floor everywhere; three of the four colour-vision-deficient figures sit in the
validator's 6 to 8 warning band, which it allows only with a second encoding. That is present: own marker shape,
envelope label, table. The last three slots of the legend (red, brown, navy) together pass `--pairs all` in both themes. The
eleven-slot palette in legend order passes the adjacent-pair checks in both themes (worst adjacent pair light
10.3 CVD / 18.7 normal, dark 10.1 / 18.8); contrast warnings as before, plus brown 2.96:1 and navy 2.62:1 on the
dark surface.

Two things the run also shows, unchanged from the nine-slot palette on main and not caused by this change: the whole
palette fails `--pairs all` (worst pairs orange/green and orange/red), as stated above for nine; and with an earlier
validator version (lightness bands 0.43 to 0.77 light, 0.48 to 0.67 dark) the yellow slot (light `#f2a600` L 0.779, dark
`#d28e05` L 0.698) and dark violet `#9887ef` (L 0.683) sat just outside the band. The validator shipped since
(bands 0.43 to 0.78 and 0.48 to 0.70) passes all eleven slots on lightness in both themes, and those three are the
validator's own documented steps, so the family colours are left as they are.

The four phase-class colours (`CLASS_COLOR` in `src/lib/util.js`, one set for both themes) did fail: on the dark
surface green `#22c55e` (L 0.723) and amber `#f59e0b` (L 0.769) were above the band, and the pair was 5.7 apart under
protanopia (floor 6). They are now `#11bb75` and `#cf9107` (L 0.70 each, hue moved 8 degrees); red `#ef4444` and blue
`#3b82f6` are unchanged. The four pass every gate on all pairs in both themes (worst pair red/amber: 6.9 colour-vision
deficient, in the warning band that needs a second encoding, which the written class name is; 17.8 normal vision).
Green and amber stay under 3:1 on white, as before, for the same reason.

A search for a twelfth hue found none that clears the floors against all eleven. Glasses were therefore grouped with
ceramics rather than given a hue, and any further class must be grouped the same way.

## Adding a family later (foams, composites, elastomers)

A family is an id on each material plus one row in three lists: `FAMILIES` in `scripts/build_engmat.py`,
`FAMILIES` in `src/lib/design.js` (label, colour per theme, marker), and the accepted ids in
`scripts/verify_engmat.py`. Charts, legend, designer and tables read the family list; nothing else is keyed to
the present eleven. A twelfth colour should not be generated (none passes): group the new class into an existing
family, as glasses are grouped with ceramics, or reuse a hue with a different marker and say so here.
A new source also needs its file pinned in `PIN`, an entry in `meta.sources`, a section in the verifier that
re-derives every value by another parsing route, and a row in the table of verdicts above.

## Machine elements page (`machine.json`, `src/lib/machine.js`)

Full list of sources, pages and derivations: `docs/MACHINE_ELEMENTS.md`. Summary of what is stored and under what terms:

| What | Source | Terms | Stored in the repository |
|---|---|---|---|
| Best-fit S/N equations (166 figures), test conditions, alloying-element sentences | MIL-HDBK-5J, the PDF already pinned for `engmat.json` (same sha256) | Distribution Statement A, approved for public release | constants and short quotations in `public/data/machine.json`; the PDF stays in gitignored `raw/` |
| Formulas for shafts, springs, bolted joints, flywheels, gears, notch sensitivity | NASA RP-1123, TM X-73305, TM-106943, RP-1228, TN D-8185, RP-1152, the 1983 gearset paper, NACA TN 2805 (all NASA Technical Reports Server, public) | US government works or NTRS "public use permitted" | formulas only, in code; no file, chart or table. Third-party charts and AGMA-derived tables reproduced inside these reports are not digitized or transcribed |
| Rolling-bearing life formulas (L10, equivalent load, life factors, Weibull scatter, static capacity definition) | NASA/TP-2013-215305 (Zaretsky), NASA RP-1105 (Hamrock and Anderson), NASA SP-38 (NTRS 20130011515, 19830018943, 19640005312; records fetched 2026-12-29: distribution PUBLIC, copyright GOV_PUBLIC_USE_PERMITTED) | US government works or NTRS "public use permitted" | formulas and one-line quotations only. **Not stored and not transcribed:** any load rating C or C_0, any X/Y or a_1 table (ISO 281, ISO 76, ABMA 9/11 and makers' catalogues are not open), and the capacity-coefficient tables 14 and 15 of RP-1105. The user enters C, C_0, X, Y |
| Journal-bearing formulas (short-bearing solution, Petroff friction, Sommerfeld long-bearing solution) and the test-bearing data used as page defaults | NACA Report 1157 (DuBois and Ocvirk, 1953) and NACA TN 2808 (NTRS 19930092184, 19930083541; same record fields) | NACA reports, NTRS "public use permitted" | formulas in code; six numbers of one test bearing (model 2) as defaults. No chart is digitized; Raimondi-Boyd charts are not used. No pV or pressure limit of any bushing material is stored (vendor data, no open source found) |
| Lamé cylinder, shrink fit, column and Hertz line-contact formulas | AFFDL-TR-69-42, Stress Analysis Manual (1969) | US Air Force report distributed by NTIS; licence evidence weaker than for NASA | **formulas only**: the scan and its charts are not stored |
| Bergsträsser spring factor | Čakmak et al., Engineering Modelling 35 (2022) 57 | CC BY 4.0, attributed on the page and here | one formula |
| Check of the Lamé hoop stress | Wikipedia, "Cylinder stress" | CC BY-SA 4.0 | nothing: cross-check only |
| Qualitative strengthening notes | NIST SP 958 (2001); Marenych and Kostryzhev, Metals 10 (2020) 1358 (CC BY 4.0); Wang et al., Entropy 20 (2018) 878 (CC BY 4.0); NASA TM-103796 | US government works and CC BY 4.0, attributed next to each note | own wording with citation |
| Titanium alloy compositions used for "alloy this base" | Salvador et al., Zenodo (already in `engmat.json`) | CC BY 4.0 | as before |

Textbooks (Shigley, Norton, Juvinall, Peterson, Wahl, Timoshenko and Goodier) are credited in general terms; nothing is transcribed from them.
