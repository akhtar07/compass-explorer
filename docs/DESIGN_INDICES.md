# Performance indices of the Design pages: what was checked, and against what

Checked on 2026-12-28. Every index in `src/lib/design.js` (`COMPONENTS`, `CHART_GUIDES`) was compared, exponent
and load case, with a table that was opened and read (text extraction and the rendered page image). Each index is
also derived below, so the exponents do not rest on the table alone. No exponent had to be changed.

## Sources that were read

**[B]** M. F. Ashby, *Material and Process Selection Charts*, The CES EduPack Resource Booklet 2, Version 1
(Granta Design, Cambridge, January 2010), 42 PDF pages. "Appendix: material indices": Table A1 "Stiffness-limited
design at minimum mass (cost, energy, eco-impact)" and Table A2 "Strength-limited design at minimum mass (cost,
energy, eco-impact)" on printed p. 34 (PDF p. 36); Table A3 "Strength-limited design: springs, hinges etc for
maximum performance" on printed p. 35 (PDF p. 37); Table A5 "Damage-tolerant design" on printed p. 36 (PDF p. 38);
appendix introduction on printed p. 33 (PDF p. 35).
Read from the Internet Archive copy of the publisher's file:
`https://web.archive.org/web/20180920122053/http://www.grantadesign.com:80/download/pdf/teaching_resource_books/2-Materials-Charts-2010.pdf`
(sha256 `b753744e121a8bc75a53d13ecae734318fb6489206a4c339c25f63791ba0b487`, 6 515 008 bytes). The booklet is
copyright Granta Design and is cited only; it is not stored in this repository and nothing is reproduced from it
beyond the index expressions.

**[L]** Ansys Granta EduPack lecture unit "Material selection" (2025 R1, 28 slides),
`https://www.ansys.com/content/dam/web/academic/education-resources/2025r1/material-selection-lecture-unit-pptselen25.pdf`.
Slide "Minimum weight design - indices" (tie σ_y/ρ, compression strut E^1/2/ρ, beam E^1/2/ρ, bending σ_y^2/3/ρ),
slides "Index for a strong, light tie-rod" and "Index for a stiff, light beam" (full derivations), and slide
"Ranking, using charts" (tie E/ρ slope 1, beam E^1/2/ρ slope 2, panel E^1/3/ρ slope 3).

**Not read.** The book M. F. Ashby, *Materials Selection in Mechanical Design* (Butterworth-Heinemann) was not
available. [B] names it as the place where the method is developed ("Background and data sources can be found in
the book 'Materials Selection in Mechanical Design' 3rd edition"; "Details of the method, with numerous examples
are given in Chapters 5 and 6"). The site therefore credits the method to the book in general terms and cites [B]
for the indices. Earlier chapter and appendix pointers into the book, written from memory, were removed.

## Index by index

σ is the failure strength σ_f of [B] (yield strength for metals; for the woods the site uses the crushing strength
along the grain). m is mass, ρ density, L length, A section area.

| Component, constraint (site) | Index maximised | Row of [B] | Also in [L] | Status |
|---|---|---|---|---|
| Tie, stiffness | E/ρ | A1, TIE: "stiffness, length specified; section area free" | yes (ranking slide) | verified, derived |
| Tie, strength | σ/ρ | A2, TIE (tensile strut) | yes (derivation slide) | verified, derived |
| Beam, stiffness | E^1/2/ρ | A1, BEAM: "stiffness, length, shape specified; section area free" | yes (derivation slide) | verified, derived |
| Beam, strength | σ^2/3/ρ | A2, BEAM: "load, length, shape specified; section area free" | yes (indices slide) | verified, derived |
| Panel, stiffness | E^1/3/ρ | A1, PANEL: "stiffness, length, width specified, thickness free" | yes (ranking slide) | verified, derived |
| Panel, strength | σ^1/2/ρ | A2, PANEL (flat plate, loaded in bending) | no | verified, derived |
| Shaft, stiffness | G^1/2/ρ | A1, SHAFT: "stiffness, length, shape specified, section area free" | no | verified, derived |
| Shaft, strength | σ^2/3/ρ | A2, SHAFT: "load, length, shape specified, section area free" | no | verified, derived |
| Column, elastic buckling | E^1/2/ρ | A1, COLUMN: "buckling load, length, shape specified; section area free" | yes (indices slide) | verified, derived |
| Column, crushing | σ/ρ | A2, COLUMN: "load, length, shape specified; section area free" | no | verified, derived |
| Pressure vessel, strength | σ/ρ | A2, CYLINDER WITH INTERNAL PRESSURE: "pressure and radius specified; wall thickness free" | no | verified, derived |
| Pressure vessel, yield before break | K_Ic/σ | A5, PRESSURE VESSEL, yield-before-break | no | verified, derived |
| Pressure vessel, leak before break | K_Ic²/σ | A5, PRESSURE VESSEL, leak-before-break | no | verified, derived |
| Spring, energy per unit volume | σ²/E | A3, SPRINGS: "maximum stored elastic energy per unit volume; no failure" | no | verified, derived |
| Spring, energy per unit mass | σ²/(Eρ) | A3, SPRINGS: "maximum stored elastic energy per unit mass; no failure" | no | verified, derived |
| Any mass index, CO₂ objective | ρ replaced by ρ·CO₂ | appendix introduction: "To minimize energy content or CO2 burden, replace ρ by H_p ρ or by CO2 ρ" | no | verified |
| Any mass index, cost objective | ρ replaced by ρ·C_m | derived here (material cost of the part = mass × price per kg); Tables A1 and A2 are titled "... design at minimum mass (cost, energy, eco-impact)" | no | derived |

## Brittle materials: how each index treats ceramics and glasses (added 2026-12-28)

A ceramic or a glass has no yield strength. What the sources report is a flexural strength (modulus of rupture, a tensile
failure stress in bending that depends on specimen size and surface finish) and a compressive strength, which is
several times larger. Neither is comparable with the tensile yield strength of a metal, and [B] itself changes the
meaning of σ_f by class (yield strength for metals, modulus of rupture for ceramics). The site does not follow [B]
in that: σ in every index is the property `sy` only, and ceramics are stored without it. Their strengths are the
separate properties `mor` (flexural strength) and `sc` (compressive strength), which can be plotted on the Materials
chart but enter no index.

| Index | Ceramics and glasses (family `ceramic`, flag `brittle` in `src/lib/design.js`) |
|---|---|
| E/ρ, E^1/2/ρ, E^1/3/ρ, G^1/2/ρ (tie, beam, panel, shaft and column, stiffness) and their CO₂ forms | ranked like any material; the designer adds a note that the ranking says nothing about brittle fracture. G of the oxide ceramics is an estimate from E and B, labelled as such; the flexure strength of the float glasses is equibiaxial (ring-on-ring) |
| σ/ρ, σ^2/3/ρ, σ^1/2/ρ (tie, beam, panel, shaft, column crushing, pressure vessel, strength) | not assessable (no σ); listed under "not assessable", never ranked, never passed |
| σ²/E, σ²/(Eρ) (springs) | not assessable (no σ) |
| K_Ic/σ, K_Ic²/σ (pressure vessel, yield or leak before break) | not assessable: "yield before break" has no meaning without a yield strength, even where K_Ic is known |
| hard limit "σ ≥" of the designer | a ceramic has no σ, so with this limit set it is not assessable, not failed |

The designer shows this as a note whenever an index contains σ and the data hold brittle materials, and the material
card of every ceramic repeats it. Woods keep their earlier convention (σ = crushing strength along the grain, stated
on every such value). Polymers are not flagged brittle: where the source reports a tensile yield stress it is stored as `sy` (basis
measured) and the polymer is ranked by σ-based indices; an epoxy, PMMA or polystyrene specimen that broke before
yielding has only a tensile strength (`uts`), which is not used as σ either, so it is not assessable there. The
polymers of one source have no density and are not assessable by any mass index; no polymer has a CO₂ value.

Two printing slips in [B], noted so nobody "corrects" the site to match them: the constraint line of the Table A2
rows for the tie, the panel and the pressurised cylinder repeats the Table A1 wording ("stiffness ... specified",
"elastic distortion"); the indices in those rows are the strength-limited ones, as the table title and the
derivations below show.

The CO₂ per kg used for that last row comes from Nuss and Eckelman (2014), Table S38: the primary-production row of
each element where the table has one, otherwise its supply-weighted TOTAL row. Every value is tagged with which, and
supply-mix values carry a badge on the site (see `docs/DATA_LICENCES_design.md`).

## Derivations

Mass is m = ρ × volume. In each case the free dimension is eliminated with the constraint, and the material
properties left in m are collected; M is the group to maximise so that m is smallest.

- **Tie.** Stiffness: δ = FL/(AE), so A = FL/(Eδ) and m = ALρ = (FL²/δ)(ρ/E). M = E/ρ.
  Strength: F/A ≤ σ, so m = FL(ρ/σ). M = σ/ρ.
- **Beam, square section b × b (shape fixed, area A = b² free).** I = b⁴/12 = A²/12.
  Stiffness: δ = FL³/(C₁EI), so A = (12FL³/(C₁Eδ))^1/2 and m ∝ ρ/E^1/2. M = E^1/2/ρ.
  Strength: σ_max = M_b(b/2)/I = 6M_b/b³, so b³ ∝ 1/σ, A ∝ σ^-2/3 and m ∝ ρ/σ^2/3. M = σ^2/3/ρ.
- **Panel, width w and length L fixed, thickness t free.** I = wt³/12.
  Stiffness: δ ∝ FL³/(Ewt³), so t ∝ E^-1/3 and m = ρwLt ∝ ρ/E^1/3. M = E^1/3/ρ.
  Strength: σ_max = 6M_b/(wt²), so t ∝ σ^-1/2 and m ∝ ρ/σ^1/2. M = σ^1/2/ρ.
- **Shaft, solid round, diameter d free.** J = πd⁴/32, A = πd²/4.
  Stiffness: θ = TL/(GJ), so d⁴ ∝ 1/G, A ∝ G^-1/2 and m ∝ ρ/G^1/2. M = G^1/2/ρ.
  Strength: τ_max = 16T/(πd³) ≤ τ_f with τ_f proportional to σ, so d³ ∝ 1/σ, A ∝ σ^-2/3. M = σ^2/3/ρ.
- **Column, solid section of fixed shape.** Buckling: F_cr = n²π²EI/L² with I ∝ A², so A ∝ E^-1/2 and
  m ∝ ρ/E^1/2. M = E^1/2/ρ. Crushing of a short column: F/A ≤ σ, as the tie. M = σ/ρ.
- **Thin-walled pressure vessel, radius R fixed, wall t free.** Hoop stress pR/t ≤ σ, so t = pR/σ and
  m ∝ ρRt ∝ ρ/σ. M = σ/ρ.
  Yield before break: a wall crack of half-length a is stable at the yield stress if σ√(πa) ≤ K_Ic, that is
  a ≤ (K_Ic/σ)²/π. The tolerable crack grows with K_Ic/σ. M = K_Ic/σ.
  Leak before break: a crack that has just penetrated the wall (2a = t) must be stable at the working stress σ:
  t ≤ 2K_Ic²/(πσ²). With t = pR/σ the pressure the vessel may carry is p ≤ (2/(πR)) K_Ic²/σ. M = K_Ic²/σ.
- **Spring.** Elastic energy stored per unit volume at stress σ is σ²/(2E); it is largest at the failure
  (yield) stress. M = σ²/E per unit volume, and σ²/(Eρ) per unit mass. (Torsion bars and leaf springs change
  the numerical constant, not the group.)
- **Material cost instead of mass.** Material cost of the part = m × C_m (price per kg), so ρ is replaced by ρ·C_m
  in a mass index, exactly as for CO₂. C_m is the raw-material estimate of `cost.json` (element prices; for carbon and low-alloy steels a steel product price, see
  `docs/DATA_LICENCES_design.md`); records without one are not assessable under this objective.
- **CO₂ instead of mass.** Embodied CO₂ of the part = m × (CO₂ per kg), so ρ is replaced by ρ·CO₂ in a mass
  index. Indices that are not mass indices (the two fracture indices, spring energy per unit volume) have no
  CO₂ form, and the designer does not offer one for them.

On a log-log chart of y against x, an index y^a/x^b = constant is a straight line of slope b/a
(`guideSlope` in `src/lib/design.js`): E/ρ slope 1, E^1/2/ρ slope 2, E^1/3/ρ slope 3 on the modulus-density
chart, as on the ranking slide of [L]; σ/ρ slope 1, σ^2/3/ρ slope 1.5, σ^1/2/ρ slope 2 on strength-density;
K_Ic/σ slope 1 and K_Ic²/σ slope 1/2 on toughness-strength; σ²/E slope 1/2 on strength-modulus.

## Sizing formulas of the designer (illustration only)

These are standard results of beam theory and are stated in the comment above `sizeComponent`; they were
re-derived on 2026-12-28 and agree with the code: simply supported beam with a central load (δ = FL³/(48EI),
σ_max = 3FL/(2b³) for a square section; panel 3FL/(2wt²)), solid shaft (θ = 32TL/(πGd⁴), τ_max = 16T/(πd³) set
to σ/2, Tresca), pinned Euler column (F = π²EI/L², I = πd⁴/64), thin-walled cylinder (t = pR/σ) with
hemispherical caps of half that thickness, spring volume 2EU/σ². No safety factor is applied.
