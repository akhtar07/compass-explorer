# Machine elements: formulas, sources, fatigue data and the alloy link

Page: `#/machine` (Design group, "Machine elements"). Code: `src/lib/machine.js` (formulas),
`src/components/MachineElements.jsx` (page), `src/components/Machine3D.jsx` (3D view),
`scripts/build_machine.py` and `public/data/machine.json` (fatigue equations, mapping table, alloying elements),
`scripts/verify_machine_data.py` and `scripts/verify_machine.py` (verifiers).

**What it is.** Closed-form analysis of ten machine elements for preliminary sizing. Eight of them (shaft to
spur gear) are applied to every record of the engineering-materials layer (`engmat.json`), with a link from the
passing material families to the alloy pages. The two bearings (sections 3.8, 3.9) take no material from that
layer: a rolling bearing is rated by its maker, a journal bearing on a full film does not depend on material,
and the page says so instead of listing materials. There is no finite-element analysis. The numbers are for screening and teaching, not design allowables;
the banner of the other Design pages is kept on this page.

**Status words.** VERIFIED: the formula was read in an open source, with page and equation number given here.
DERIVED: a standard result that was derived (the derivation is given) and checked for consistency with a
verified formula, but not read in an open source. Derived results are named as such on the page.

**Textbooks.** The methods are the standard ones of machine design teaching (Shigley, Norton, Juvinall, Peterson,
Wahl, Timoshenko and Goodier). These books are credited in general terms only: nothing was transcribed from
them, and no chart or table of theirs is stored. Where no open closed form exists (stress concentration factor
K_t, surface factor k_a, Lewis form factor Y or geometry factor J, gear factors K_a, K_m, K_v, spring-wire
allowables, friction coefficients) the page asks the user for the value and gives guidance text.

## 1. Sources

| Key | Source | Licence evidence | Used for |
|---|---|---|---|
| RP1123 | S. H. Loewenthal, *Design of Power-Transmitting Shafts*, NASA RP-1123 (1984), NTRS 19840018973 | NTRS: public, government work | shaft, Marin factors, steel fatigue rule |
| TN2805 | P. Kuhn, H. F. Hardrath, NACA TN 2805 (1952), NTRS 19930083528 | NTRS: public, government work | notch sensitivity |
| ASM1 | *Astronautic Structures Manual*, vol. 1, NASA TM X-73305 (1975), section B3, NTRS 19760071125 | NTRS: public, government work | spring |
| CAKMAK | D. Čakmak et al., *Engineering Modelling* 35 (2022) 57, doi:10.31534/engmod.2022.1.ri.04m | CC BY 4.0 | Bergsträsser factor |
| TM106943 | J. A. Chambers, *Preloaded Joint Analysis Methodology for Space Flight Systems*, NASA TM-106943 (1995), NTRS 19960012183 | NTRS: public, government work | bolted joint |
| RP1228 | R. T. Barrett, *Fastener Design Manual*, NASA RP-1228 (1990), NTRS 19900009424 | NTRS: public, government work (third-party reprints in it are not used) | nut factor guidance |
| AFFDL | Maddux, Vorst, Giessler, Moritz, *Stress Analysis Manual*, AFFDL-TR-69-42 (1969), AD-759 199 | US Air Force report distributed by NTIS, unclassified; the licence evidence is weaker than for the NASA reports, so **formulas only** are used: the scan and its charts are not stored | Lamé cylinder, shrink fit, columns, Hertz line contact |
| WIKI | Wikipedia, "Cylinder stress", revision 1379771578 | CC BY-SA 4.0; used as a **cross-check only**, nothing stored | check of the Lamé hoop stress |
| TND8185 | Kirk, Studer, Evans, *Mechanical Capacitor*, NASA TN D-8185 (1976), NTRS 19760013546 | NTRS: public use permitted | flywheel |
| RP1152 | Coy, Townsend, Zaretsky, *Gearing*, NASA RP-1152 (1985), NTRS 19860005142 | NTRS: public use permitted (its AGMA-derived tables are not transcribed) | spur gear |
| SAVAGE | Savage, Coy, Townsend, "The Optimal Design of Standard Gearsets" (1983), NTRS 19830011874 | NTRS: public use permitted | gear contact stress |
| MIL5J | MIL-HDBK-5J (2003), pinned in the repository, sha256 a288e744...206f5c | Distribution Statement A | S/N equations, column formulas, alloying statements |
| ZARETSKY | E. V. Zaretsky, *Rolling Bearing Life Prediction, Theory, and Application*, NASA/TP-2013-215305 (2013), NTRS 20130011515, https://ntrs.nasa.gov/citations/20130011515, sha256 38d08211...c4593b | NTRS: public, public use permitted; author NASA Glenn | rolling bearing |
| RP1105 | B. J. Hamrock, W. J. Anderson, *Rolling-Element Bearings*, NASA RP-1105 (1983), NTRS 19830018943, https://ntrs.nasa.gov/citations/19830018943, sha256 9fab56f3...0278c3 | NTRS: public, public use permitted (also printed as a handbook chapter: formulas and one-line quotations only; its capacity-coefficient tables 14, 15 are not transcribed) | rolling bearing |
| TR1157 | G. B. DuBois, F. W. Ocvirk, *Analytical Derivation and Experimental Evaluation of Short-Bearing Approximation for Full Journal Bearings*, NACA Report 1157 (1953), NTRS 19930092184, https://ntrs.nasa.gov/citations/19930092184, sha256 030bfd37...bd0d7b | NTRS: public, public use permitted (NACA report) | journal bearing |
| TN2808 | F. W. Ocvirk, *Short-Bearing Approximation for Full Journal Bearings*, NACA TN 2808 (1952), NTRS 19930083541, https://ntrs.nasa.gov/citations/19930083541, sha256 e699cb20...c89ebf | NTRS: public, public use permitted | journal bearing (same equations; cross-read) |
| SP38 | E. E. Bisson, W. J. Anderson, *Advanced Bearing Technology*, NASA SP-38 (1964), NTRS 19640005312, https://ntrs.nasa.gov/citations/19640005312, sha256 c33134fa...9cac81 | NTRS: public, public use permitted | static capacity definition; standing of the infinite-bearing solution |
| NIST958, METALS, ENTROPY, TM103796 | NIST SP 958 (2001) pp. 14-15; Marenych and Kostryzhev, *Metals* 10 (2020) 1358; Wang et al., *Entropy* 20 (2018) 878; NASA TM-103796 (1991) | US government work; CC BY 4.0; CC BY 4.0; NTRS public | qualitative strengthening notes |

None of the files except MIL-HDBK-5J (already pinned for `engmat.json`) is stored in the repository or read by a
build script: only formulas, page numbers and a few one-line quotations are used, and they are in this document
and in the code comments.

## 2. Printed errors in the sources (the corrected values are used, never the misprints)

| Place | Printed | Correct | How found |
|---|---|---|---|
| AFFDL eq. (8-36), p. 8-69 | F_t = a²p_i/(b²−a²)·(1 − b²/r²) | F_t = (a²p_i − b²p_o)/(b²−a²) + a²b²(p_i−p_o)/((b²−a²)r²) | duplicates the radial special case; the manual's own reduced forms (8-39), (8-42) and WIKI agree with the corrected form |
| AFFDL sample problem 8.4.1.3, p. 8-70 | F_s,max = 22,500 psi | 18,000 psi | arithmetic, 2,250,000/125 |
| AFFDL sample problem 2.3.1.6, pp. 2-47, 2-48 | L′/ρ = 212, P_cr = 13,100 lb | L′/ρ = 202, P_cr = 7,250 lb | three slenderness values on one page |
| RP1152 example, p. 35 | steel with "a known life three times that of AISI 9310" | the printed answers (627 million cycles, 1045 h, 408 h) are for AISI 9310 without the factor 3 | recomputed eq. (68) |
| RP1152 eq. (58), p. 31 | SI form "482 H_B − 69 kPa" | not unit-consistent; not used | units |
| RP1123 Table III, p. 12 | k_c = 0.864 (99.9 %, 5 %) | 0.845 = 1 − 0.05 × 3.090 | every other cell equals 1 − s z |

| ZARETSKY p. 41 (text) | "The system L10 life for the five-bearing planetary set is 774 hr" | 844 h, as in its own Table XII (p. 39); 774 h is the whole bearing system | 3529 × 5^(−1/1.125) = 844 |

Also: the dossier inventory counted 164 best-fit figures in MIL-HDBK-5J; the independent second parse found 166
(two captions printed without the full stop, two equations printed as "Log ( Nf )"). 166 is what is stored.

## 3. Formulas by element

Symbols are SI inside the code. FoS = factor of safety. "Marin product" = k_a k_b k_c k_d k_misc.

### 3.0 Fatigue strength and factors shared by the elements

| Formula | Status | Source |
|---|---|---|
| Part fatigue limit σ_f = (product of k factors) σ*_f | VERIFIED | RP1123 eq. (19), p. 9 |
| Steel rule: σ*_f ≈ 0.5 σ_u up to σ_u = 1400 MPa, 700 MPa above | VERIFIED | RP1123 eq. (20), p. 9: "a rough rule of thumb for steel" |
| Finite life, steels: straight log-log line from σ′_f = σ_u + 345 MPa at one cycle to σ*_f at 10⁶ cycles, b = log(σ′_f/σ*_f)/6 | VERIFIED | RP1123 eq. (27), p. 17 and p. 18. Applied here at specimen level (before the k factors), which is the conservative reading |
| Size factor k_b = 1 below 7.6 mm; (d/7.6 mm)^−0.068 to 50 mm; 1.85 d^−0.19 (mm) to 250 mm | VERIFIED | RP1123 eqs. (21), (22), p. 11. Applied with the shaft diameter, the spring wire diameter and the bolt diameter; cylinder, flywheel and gear take k_b = 1 unless a value is entered under "other factors" |
| Reliability k_c = 1 − 0.08 z | VERIFIED table, DERIVED closed form | RP1123 Table III, p. 12 (8 % column reproduced to three figures) |
| Temperature k_d = 1 from −73 to 316 °C for steels; otherwise entered | VERIFIED | RP1123 p. 12 |
| K_f = 1 + q (K_t − 1) | VERIFIED | RP1123 eq. (24), p. 13 |
| q = 1/(1 + √(A/r)) | VERIFIED | TN2805 eq. (1), p. 4, with zero flank angle. √A is entered by the user (chart only, TN2805 Fig. 3); 0 gives q = 1 |
| Modified Goodman σ_a/σ_f + σ_m/σ_u = 1/n | VERIFIED | RP1123 eq. (9), p. 7 |
| Shear from tensile strengths: τ = σ/√3 | VERIFIED | RP1123 p. 8 (distortion energy) |
| Life: the N at which the fatigue FoS is 1, by bisection between 10³ and 10⁹ cycles | DERIVED | numerical inversion of the above |

### 3.1 Shaft

| Formula | Status | Source |
|---|---|---|
| τ = 16 T B/(π d³), σ = 32 M B/(π d³), B = 1/(1 − (d_i/d)⁴) | VERIFIED | RP1123 eqs. (3), (4), p. 3 |
| σ_ef = (32B/(πd³)) √([M + F d(1+α²)/8]² + ¾T²); FoS = σ_y/σ_ef; diameter for a FoS | VERIFIED | RP1123 eqs. (5), (6), p. 3. K_t is not applied to the static check of a ductile metal (RP1123 p. 3) |
| General fluctuating load: d³ = (32 FS B/π) √((M_m/σ_u + M_a/σ_f)² + ¾(T_m/σ_y + T_a/σ_f,t)²) | VERIFIED | RP1123 eq. (18), p. 9 ("modified Goodman" on the page) |
| ASME elliptic: d³ = (32 FS B/π) √((M_r/σ_f)² + ¾(T_m/σ_y)²) | VERIFIED | RP1123 eq. (17), p. 9 |
| Elliptic with mean bending and alternating torque: (σ′_a/σ_f)² + (σ′_m/σ_y)² = 1/n² with von Mises amplitudes | DERIVED | common textbook form; identical to eq. (17) for reversed bending with steady torque (checked numerically) |
| Twist θ = T L/(G J) | DERIVED | elementary torsion |
| Miner's rule and mean-load correction (verifier only) | VERIFIED | RP1123 eqs. (28), (29), (31), pp. 17-18 |

Worked example used as a test: RP1123 application example, pp. 18-19 (SAE 1045, FS 2): 313 MPa, 125 MPa,
b = 0.165, d = 0.056 m; all steps reproduce.

### 3.2 Helical compression spring

| Formula | Status | Source |
|---|---|---|
| τ = K 8 P D/(π d³) | VERIFIED | ASM1 B3 eqs. (1), (2), p. 1 |
| Wahl K = (4C−1)/(4C−4) + 0.615/C | VERIFIED | ASM1 B3 p. 2 |
| Bergsträsser K = (4C+2)/(4C−3) | VERIFIED | CAKMAK eq. (8b), p. 63 |
| δ = 8 N P D³/(G d⁴); rate k = G d⁴/(8 N D³) | VERIFIED | ASM1 B3 eqs. (3), (5), p. 3 |
| Solid height (N_a + N_end) d; load and stress at solid | DERIVED | geometry |
| Buckling: δ_cr = L C₁[1 − √(1 − C₂/λ²)], λ = αL/D, C₁ = E/(2(E−G)), C₂ = 2π²(E−G)/(2G+E) | DERIVED, shown as approximate | Haringx's result as given in the standard texts; ASM1 gives buckling as a chart only (B3 eq. (6), Fig. B 3.1.1-2) |
| Fatigue: Goodman in shear with τ_a, τ_m; S_se and S_su entered by the user, else σ_f/√3 and σ_u/√3 | DERIVED | Goodman applied to shear. Spring-wire endurance data are not in an open numeric source |
| G = E/2.6 when the record has no shear modulus | DERIVED, flagged | isotropic, ν = 0.3 |

### 3.3 Bolted joint

| Formula | Status | Source |
|---|---|---|
| Preload P₀ = T/(K D) | VERIFIED | TM106943 eq. (1), p. 4; RP1228 p. 17 |
| A_t = (π/4)(D − 0.9743 p)² | VERIFIED | TM106943 eq. (4), p. 5 (printed for unified threads; the ISO metric form uses 0.9382 p, a difference below 2 % in area for standard pitches: stated here, not applied) |
| P₀,max = P₀(1+u); P₀,min = P₀(1−u) less 5 % relaxation | VERIFIED | TM106943 eqs. (11) to (16), pp. 6-7 (0.714 T/KD for u = 0.25) |
| K_b = A E_b/L | VERIFIED | TM106943 eq. (32), p. 12 |
| K_j = π E_j D/(2 ln[5(L+0.5D)/(L+2.5D)]) (nut); π E_j D/ln[5(2L+0.5D)/(2L+2.5D)] (tapped) | VERIFIED | TM106943 eqs. (33), (44): 45° pressure cones |
| φ = K_b/(K_b+K_j); ΔP_b = n φ P; P_b = P₀,max + n φ P | VERIFIED | TM106943 eqs. (29), (30), (17) |
| Separation: clamp load lost (1 − nφ) P; factor = P₀,min/((1 − nφ)P) | VERIFIED | TM106943 eqs. (67), (68), p. 19 |
| FoS on yield = (σ_y A_t − P₀,max)/(n φ P): factor on the external load | DERIVED | from eq. (17) |
| Fatigue: σ_a = nφ(P_max − P_min)/(2A_t), σ_m = [P₀,max + nφ(P_max+P_min)/2]/A_t, Goodman on the amplitude at that mean | DERIVED | from eq. (30) and RP1123 eq. (9); RP1228 p. 13 supports that only the part above the preload alternates |

Worked examples used as tests: TM106943 Table I (five A-286 fastener sizes, 20 printed numbers).

### 3.4 Thick-walled cylinder and shrink fit

| Formula | Status | Source |
|---|---|---|
| σ_r = (a²p_i − b²p_o)/(b²−a²) − a²b²(p_i−p_o)/((b²−a²)r²) | VERIFIED | AFFDL eq. (8-35), p. 8-69 |
| σ_t = (a²p_i − b²p_o)/(b²−a²) + a²b²(p_i−p_o)/((b²−a²)r²) | VERIFIED (corrected) | AFFDL eq. (8-36) is misprinted (section 2); its reduced forms (8-39), (8-42) and WIKI give this |
| σ_z = (p_i a² − p_o b²)/(b²−a²), closed ends | VERIFIED | AFFDL eq. (8-37) |
| τ_max = p_i b²/(b²−a²), internal pressure | VERIFIED | AFFDL eq. (8-40) |
| von Mises stress at bore and outside from the three principal stresses; FoS = σ_y/σ′ | DERIVED | at the bore, closed ends, internal pressure only it reduces to √3 p_i b²/(b²−a²) |
| Fatigue: von Mises of the stress amplitude and of the mean at the bore, Goodman | DERIVED | proportional loading |
| Fit pressure p = δ / {(R/E_h)[(C²+R²)/(C²−R²) + ν_h] + (R/E_s)[(R²+A²)/(R²−A²) − ν_s]} | VERIFIED | AFFDL eqs. (9-36) to (9-38), p. 9-39 (δ radial) |
| Hub hoop stress p(C²+R²)/(C²−R²); hollow shaft −2pR²/(R²−A²) | VERIFIED | AFFDL p. 9-39 |
| Torque capacity T = 2π R² L μ p; axial capacity 2π R L μ p | DERIVED | friction on the fit surface |

Worked example used as a test: AFFDL sample problem 8.4.1.3 with the corrected 18,000 psi.

### 3.5 Rotating disk, flywheel

| Formula | Status | Source |
|---|---|---|
| Energy per mass = K_s σ/ρ | VERIFIED | TND8185 p. 8 |
| Pierced disk: σ_max = ((3+ν)/4)[1 + (a/b)²(1−ν)/(3+ν)] ρω²b²; K_s = [(a/b)²+1]/[3+ν+(a/b)²(1−ν)]; KE = ¼ m ω²(b²+a²) | VERIFIED | TND8185 appendix B, p. 32; its Table 2 values (0.47, 0.38, 0.30) reproduce |
| Thin rim: σ = ρω²b², K_s = [1+(a/b)²]/4 | VERIFIED | TND8185 pp. 32-33 |
| Solid disk: σ_max = ((3+ν)/8) ρω²b², K_s = 2/(3+ν) | DERIVED | classical plane-stress solution; half the pinhole value |
| Stress through the radius (plot) | DERIVED | classical solution; reduces to the verified maximum at r = a |
| Speed at yield, fatigue between two speeds (σ ∝ ω²) | DERIVED | rearrangement |

The quantity K_s σ_y/ρ is why the page links to the Materials chart with σ_y against ρ: lines of constant
σ_y/ρ rank flywheel materials (the same index as the strong, light tie of `docs/DESIGN_INDICES.md`).

### 3.6 Column

| Formula | Status | Source |
|---|---|---|
| Euler F = π²E/(L′/ρ)², L′ = L/√C | VERIFIED | AFFDL eqs. (2-1), (2-2), p. 2-40; MIL5J 1.3.8 |
| C: fixed-free 0.25, pinned-pinned 1, fixed-pinned 2.05, fixed-fixed 4 | VERIFIED | AFFDL Table 2-1, p. 2-41 |
| Johnson F = F_co[1 − F_co(L′/ρ)²/(4π²E)] below (L′/ρ)_cr = π√(2E/F_co) | VERIFIED | AFFDL eqs. (2-10), (2-12); F_co taken as the yield strength (AFFDL p. 2-69: "approximately equal to F_cy for a rough estimate") |
| Section properties of round, tube, rectangle | DERIVED | geometry |

A material without a yield strength (ceramic, wood, glass) gets the Euler load only and the verdict
"elastic only": crushing is not assessed. Worked example used as a test: AFFDL 2.3.1.6 with the corrected values.

### 3.7 Spur gear

| Formula | Status | Source |
|---|---|---|
| r_p = N m/2, r_b = r_p cos φ, r_a = r_p + m; W_t = T/r_p, W_N = W_t/cos φ | VERIFIED | RP1152 pp. 29, 36 |
| Contact path Z, base pitch, contact ratio | VERIFIED for identical gears, general form DERIVED | RP1152 p. 36 |
| Lewis S_b = W_t/(F m Y), with factors: S_b = (W_t/(F m J)) K_a K_s K_m/K_v | VERIFIED (form) | RP1152 eqs. (52), (53), p. 27. Y or J and every K are entered by the user, default 1; the AGMA-derived tables of the report are not transcribed |
| Hertz σ_H = √{[W_t/(π F cos φ)](1/ρ₁+1/ρ₂)/[(1−ν₁²)/E₁+(1−ν₂²)/E₂]}, ρ_i = r_p,i sin φ | VERIFIED | SAVAGE eq. (48); equals AFFDL's two-cylinder formula (0.798 form, sample problem 11.6) |
| Load factors K_a K_m/K_v applied to the Hertz load | DERIVED | same load as in bending |
| Contact FoS on load = (allowable/σ_H)², allowable entered | DERIVED | σ_H ∝ √load |
| Idler: 70 % of the one-direction allowable | VERIFIED | RP1152 p. 31 |
| Bending fatigue from the materials layer: repeated (R = 0) or reversed tooth stress, Goodman | DERIVED | ignores case hardening and fillet stress concentration unless K_f or J is entered |
| Pitting life T₁₀ = 6.44×10⁹ W_N^−4.3 F^3.9 Σρ^−5.0 l^−0.4 (N, mm; millions of stress cycles); G₁₀ = T₁₀ N^(−1/2.5); Weibull slope 2.5 | VERIFIED | RP1152 eqs. (67) to (70), pp. 35-37. **Valid for carburized AISI 9310 only** (constant fitted to NASA tests); shown with that label and independent of the selected material |

Worked example used as a test: RP1152 pp. 35-36 (627 million cycles, 1045 h, 408 h at 99 %), read as AISI 9310.

### 3.8 Rolling-element bearing (no material from the materials layer)

C, C_0, X, Y and the life factors a_2, a_3 are **entered by the user**. ISO 281, ISO 76, ABMA 9/11 and makers'
catalogues are not open sources: no rating, no X/Y table and no a_1 table is transcribed. What the open sources
say about X and Y is only where to find them: "Factors X and Y are given in bearing manufacturers' catalogs for
specific bearings" (RP1105 p. 34); "values of X and Y for different bearing types are given in the ANSI/ABMA
standards" (ZARETSKY p. 15). The page default X = 1, Y = 0 is a purely radial load, and the starting value of C
is a labelled placeholder with a warning until it is changed.

| Formula | Status | Source |
|---|---|---|
| L10 = (C/P)^p, millions of inner-race revolutions; p = 3 ball, 10/3 roller | VERIFIED | ZARETSKY eq. (48), p. 12, and p. 33: "For ball bearings p = 3 and for roller bearings p = 10/3"; RP1105 p. 33: "L = (C/F_e)^m ... m 3 for elliptical contacts and 10/3 for rectangular contacts" |
| Equivalent load P = X F_r + Y F_a | VERIFIED | ZARETSKY eq. (3), p. 3; RP1105 p. 34 |
| C defined at 10⁶ revolutions and 90 % survival | VERIFIED | RP1105 p. 33: "the load that a bearing can carry for 1 million inner-race revolutions with a 90 percent chance of survival" |
| Adjusted life L_na = a_1 a_2 a_3 (C/P)^p | VERIFIED | ZARETSKY eq. (86), p. 32. a_2 a_3 is one user-entered product; RP1105 section 12.5 (p. 35) gives orientation only ("Life improvements of 3 to 8 times are not uncommon" for vacuum-melted steels) |
| Weibull: ln ln(1/S) = e ln(L/L_β); life at S over life at 0.9 = [ln(1/S)/ln(1/0.9)]^(1/e) | VERIFIED | ZARETSKY eq. (17), p. 5, and eq. (C2b), p. 51; RP1105 eq. (76), p. 33 |
| Reliability factor a_1 from that ratio | DERIVED | the Weibull line evaluated at S. It is **not** the a_1 table of ISO 281 (not open). Above 90 % it extrapolates into the early failures, where "experimental life is longer than that obtained from the two-parameter Weibull plot" (ZARETSKY p. 6, good fit between 10 and 60 % failed): flagged on the page |
| Weibull slope e = 1.11 (ball), 1.125 (roller); option 1.5 | VERIFIED | ZARETSKY p. 38: "1.11 for ball bearings (Ref. 9) and 1.125 for roller bearings (Ref. 10) ... most rolling bearing life data exhibit Weibull slopes between 1 and 2"; RP1152 eq. (75), p. 37: "For cylindrical or tapered bearings e = 3/2 and for ball bearings e = 10/9" |
| Life in hours = L × 10⁶ / (60 × rpm) | DERIVED, checked | unit conversion; reproduces ZARETSKY p. 18 (20.5 million revolutions at 10 000 rpm = 34.2 h) |
| n identical bearings in strict series: L_sys = L n^(−1/e) | VERIFIED | ZARETSKY eq. (47), p. 12, with equal lives; reproduces Table XII (3529 h, five bearings, 844 h) |
| Required C for a target life: C = P [L_req /(a_1 a_2 a_3 n^(−1/e))]^(1/p); chance of reaching the target | DERIVED | eq. (86) and eq. (17) solved for C and for S |
| C_0: static load giving a permanent deformation of 0.0001 of the rolling-element diameter; do not exceed it | VERIFIED | RP1105 p. 35: "it is important to avoid exposing a bearing to a static load that exceeds C_0"; SP38 p. 168 |
| Static safety s_0 = C_0/P_0 | DERIVED-ONLY | a ratio; no open source states it or required values. The static equivalent load P_0 (ISO 76 factors X_0, Y_0) is not in an open source: P_0 is entered, and when it is empty the dynamic P is used with a warning |

Limits stated on the page: L10 is rolling-contact fatigue only (no wear, lubrication failure, contamination,
cage); ZARETSKY (p. 43) argues that p = 10/3 under-predicts modern roller bearings (field data fitted p = 5.2).
**Material link: none.** `engmat.json` holds no bearing steel (no AISI 52100, M-50 or 440C record), and a rating
life cannot be computed from tensile or S/N data. The one material statement shown is qualitative, from RP1105
p. 35 ("the basic dynamic capacity as defined by AFMBA [sic] in 1949 is based on an air-melted 52100 steel, hardened to
at least Rockwell C 58").

Worked examples used as tests (all ZARETSKY): hours at 10 000 rpm, p. 18 (20.5, 53, 183.3 million revolutions =
34.2, 88.3, 305.5 h); Table XII, p. 39, eight L10/L50 pairs at slopes 1.125 and 1.11 (for example 20 890 and
111 476 h); strict series, 3529 h × 5 bearings = 844 h; load-life law with C/P = 5.27, p. 43: p = 4 gives
774 h, p = 5 gives 4065 h, p = 5.2 gives 5627 h (the first and last hold to the three printed figures of C/P).

### 3.9 Hydrodynamic journal bearing (no material from the materials layer)

Full 360° bearing, steady load, one viscosity. Symbols of TR1157 (p. 2): n eccentricity ratio, N′ rev/s,
p′ = P/(l d), c_d diametral clearance, c_r = c_d/2, U = π d N′. Raimondi-Boyd charts are not used or digitized.

| Formula | Status | Source |
|---|---|---|
| Sommerfeld number S = (μN′/p′)(d/c_d)² | VERIFIED | TR1157 symbols, p. 2 |
| Short bearing (Ocvirk): load P = (μUl³/(4c_r²)) n/(1−n²)² [π²(1−n²)+16n²]^½; capacity number C_n = S(l/d)² = (1−n²)²/(πn[π²(1−n²)+16n²]^½) | VERIFIED | TR1157 eqs. (16), (17), p. 6: "the capacity number C_n ... may be recognized as the Sommerfeld number S times the square of the length-diameter ratio" |
| Eccentricity ratio n from C_n | DERIVED (numerical inversion of eq. 17) | bisection; the Python uses the dimensional load balance of eqs. (15), (15a) and another root finder |
| Minimum film thickness h_min = c_r (1 − n) | VERIFIED | TR1157 symbols, p. 2: "fluid film thickness at closest approach, c_r(1−n)" |
| Attitude angle tan φ = π(1−n²)^½/(4n) | VERIFIED | TR1157 eq. (18), p. 6 |
| Petroff friction (no load, centred) F_0 = 2π²μ d l N′ (d/c_d) | VERIFIED | TR1157 eq. (22), p. 7: "the well-known Petroff value of friction force at zero load" |
| Friction under load F = F_0/(1−n²)^½; f = F/P; friction variable f(d/c_d)(l/d)² = C_n 2π²/(1−n²)^½ | VERIFIED | TR1157 eqs. (19) to (21), pp. 6-7 |
| Peak pressure: θ_max = arccos[(1−(1+24n²)^½)/(4n)], k = p_max/p′ = C_n 6πn sin θ_max/(1+n cos θ_max)³; angle ahead of the load line α = θ_max + φ − 180° | VERIFIED (k, θ_max), DERIVED (α from the geometry of Fig. 8) | TR1157 eqs. (26), (27), p. 7 |
| Oil flow the converging film needs Q_r = π d l c_d (N′/2) n | VERIFIED | TR1157 eq. (23), p. 7 |
| Long bearing without end flow (Sommerfeld, 360° film): S = (2+n²)(1−n²)^½/(12π²n) | VERIFIED, shown for comparison only | TR1157 eq. (32), p. 20. SP38 p. 86: the infinite-bearing solutions "are of academic interest ... but they are not in themselves useful for designing bearings" |
| Torque F d/2, power F U, p·V | DERIVED | force times arm, force times speed |
| Checks against an entered minimum film thickness, unit load and p·V | DERIVED-ONLY | limits are user-entered: no open source with pV or p limits of bushing materials was found, so none is stored and no material list is shown |

Validity stated on the page: "In practical use, this approximation applies best to bearings having a
length-diameter ratio up to 1" (TR1157 summary, p. 1), warning above l/d = 1; viscosity and clearance at the film
temperature (TR1157 p. 19: c_d 0.0033 in at room temperature, 0.0020 in at 197 °F); no temperature rise, no
turbulence, no whirl, no misalignment or deflection. The friction uses the full 360° film and the load the 180°
converging film, as in the report.

Worked examples used as tests: TR1157 model 2, pp. 19-20 (d = l = 1⅝ in, P = 2200 lb, p′ = 833 psi, 5000 rpm,
μ = 2.42×10⁻⁶ reyn, c_d = 0.0020 in): C_n = 0.159, n = 0.415, k = 2.50, peak-pressure angle 19½°, attitude
angle 60°, and n = 0.106 from eq. (32). These are also the page defaults, in SI. The four McKee tests of the
table on p. 20 (C_n 0.0815, 0.0785, 0.0300, 0.0352 with n, φ, α, k read by the authors from their charts) agree
within 0.8 % (n), 2.5 % (φ, k) and 3.5 % (α). The closed forms (15), (15a), (19) are also checked against direct
numerical integration of the report's integrals.

**3D view.** Rolling bearing: bore, outside diameter, width and number of rolling elements are inputs for the
drawing only; ring thickness and rolling-element size are schematic. Journal bearing: true d and l, computed n
and φ, clearance drawn about a hundred times too large (stated under the view).

## 4. Fatigue data

**Builder.** `scripts/build_machine.py` reads the pinned MIL-HDBK-5J with `pdftotext -layout` and parses every
"Best-fit S/N curves" figure: caption, K_t, temperature, product form, tensile strength of the tested lot and
the equation(s) `Log Nf = A1 − A2 log (Seq − A4)` with the equivalent-stress definition (`Seq = Smax(1−R)^A3`
or `Seq = Sa + c Sm`). Result: 166 figures, 166 with an equation, 150 evaluable from the text, 45 of them
unnotched at room temperature. Stresses are ksi in the file.

**Independent verifier.** `scripts/verify_machine_data.py` re-reads the same PDF with PyMuPDF and a hand-written
character scanner (no shared code with the builder) and compares every constant, caption, K_t and equivalent
stress form, recounts the figures, re-checks every row of the mapping table against the captions and against
`engmat.json`, finds every quoted sentence on its page, and recounts the titanium compositions from the Zenodo
CSV. Last run: 956 of 956 checks pass.

**How a curve is used.** The fitted mean curve is evaluated at R = −1 and the design life to give the fully
reversed strength of the polished axial specimen; the element then applies the Marin factors and the Goodman
line. Flags on the page: curve not fitted at R = −1 (nearest fitted ratio, Goodman conversion, a derived step);
tested stress ratios printed only in the plot legend (cannot be checked from the text); value capped at the
tensile strength of the lot; life beyond 10⁷ cycles. Badge: `typical` (a mean curve, not an allowable).

**Mapping table** (explicit, in `build_machine.py`, never by name matching; 23 curves to 26 records). Rule: only
room-temperature, unnotched (K_t = 1), evaluable curves, and only to records whose condition is that temper
family alone.

| Figure | Alloy | Temper | Form tested | Records | Note |
|---|---|---|---|---|---|
| 2.3.1.2.8(a) | 4130 | normalized | sheet | mil:2.3.1.0(c1), mil:2.3.1.0(g1) | record is the handbook table for AISI 4130, 4135 and 8630 at one strength level (the 4130 columns are sheet); the curve is 4130 sheet, normalized, and the table says normalized and tempered, stress relieved |
| 2.6.8.1.8(a) | PH15-7Mo | TH1050 | sheet | mil:2.6.8.0(b) |  |
| 3.2.1.1.8(a) | 2014 | T6 | wrought products | mil:3.2.1.0(d), mil:3.2.1.0(e), mil:3.2.1.0(f), mil:3.2.1.0(g) | curve pools drawn rod, rolled bar and rod, extruded rod and bar, hand forging and die forging; records are the T6-family tables of those forms |
| 3.2.3.1.8(a) | 2024 | T4 | wrought products | mil:3.2.3.0(i2) | curve pools rolled bar, drawn rod, extruded rod and bar; record also lists T42 |
| 3.2.3.1.8(e) | 2024 | T3 | sheet | mil:3.2.3.0(b1) | record also covers T351 plate and T361 |
| 3.7.3.1.8(a) | 7049 | T73 | die | mil:3.7.3.0(c) | curve pools die and hand forgings |
| 3.7.4.1.8(a) | 7050 | T7351X | extruded shape | mil:3.7.4.0(e1) |  |
| 3.7.4.2.8(a) | 7050 | T7451 | plate | mil:3.7.4.0(b1) | longitudinal, T/2 location |
| 3.7.4.2.8(e) | 7050 | T7451 | plate | mil:3.7.4.0(b1) | long transverse |
| 3.7.4.2.8(h) | 7050 | T7452 | hand forgings | mil:3.7.4.0(d) | longitudinal |
| 3.7.4.2.8(i) | 7050 | T7452 | hand forgings | mil:3.7.4.0(d) | long and short transverse |
| 3.7.4.3.8(a) | 7050 | T7651X | extruded shape | mil:3.7.4.0(e3) |  |
| 3.7.6.1.8(a) | 7075 | T6 | product forms | mil:3.7.6.0(g1) | curve pools drawn and rolled rod, bar, extruded bar and rod |
| 3.7.6.1.8(d) | 7075 | T6 | sheet | mil:3.7.6.0(b1) |  |
| 3.7.8.1.8(a) | 7175 | T73511 | extrusion | mil:3.7.8.0(d) |  |
| 3.7.10.2.8(a) | 7475 | T7351 | plate | mil:3.7.10.0(c) |  |
| 4.2.1.4.8(a) | AZ31B | F | forged | mil:4.2.1.0(d) | forged disk, transverse |
| 4.2.3.2.8(a) | ZK60A | T5 | extruded bar | mil:4.2.3.0(c) |  |
| 5.3.2.2.8(a) | Ti-8Al-1Mo-1V | duplex annealed | sheet | mil:5.3.2.0(b2) |  |
| 5.4.1.1.8(a) | Ti-6Al-4V | annealed | bar | mil:5.4.1.0(c1), mil:5.4.1.0(c2) | zero mean stress (R = -1) equation only |
| 5.4.2.1.8(a) | Ti-6Al-6V-2Sn | annealed | die forging | mil:5.4.2.0(d) | curve pools plate and die forging |
| 6.3.3.1.8(a) | Inconel 625 | annealed | bar | mil:6.3.3.0(c) |  |
| 6.3.3.1.8(c) | Inconel 625 | annealed | sheet | mil:6.3.3.0(b) |  |

Deliberately unmapped, because the record spans several strength levels or tempers, or the curve is for one
heat treatment the record does not single out: 4340, 300M, 17-4PH, PH13-8Mo, Custom 455, 6061, Ti-6Al-4V sheet,
Ti-13V-11Cr-3Al, Inconel 718. Steels among them fall back to the RP1123 rule (badge `estimate`); the others
show "not assessed for fatigue". No rule of thumb is applied to aluminium, titanium, nickel, copper or magnesium
alloys: none was found in an open source. Ceramics, glasses, polymers and woods are never assessed for fatigue.
Brittle families have no yield strength in this layer and their flexural (`mor`) and compressive (`sc`)
strengths are not put in its place.

## 5. The alloy link

Flow on the page: element and loads, then required properties (σ_y, fatigue strength at N, E for a column),
then the materials and families that pass, then a base metal (Fe, Al, Ti, Ni, Cu, Mg), then "Alloy this base".

- **Elements listed.** Only those a pinned open source names: MIL-HDBK-5J sentences (page and quotation stored
  in `machine.json`, each re-found by the verifier) and, for titanium, the compositions of the 286 published
  alloys (Salvador et al., Zenodo, CC BY 4.0) and the handbook alloy names already in `engmat.json`.
- **Phase behaviour.** For each base-element pair in `pairs.json`: the CALPHAD label first, with database and
  year, and the out-of-fold model prediction in a separate column with a "differs" mark where they disagree
  (for example Ti-Mo, Fe-Mo, Mg-Zn). Pairs outside the 970 systems are shown as "not in the binary data".
- **Steels.** No pair-class link: the data hold no C, N, O, B, H, P or S, so Fe-C is absent. The page says so.
- **Strengthening notes** per class, qualitative, each cited: partial solubility (precipitation hardening
  candidate; NIST958, MIL5J), isomorphous (solid-solution strengthening only; METALS, MIL5J), intermetallic
  (strong as a fine dispersion, brittle in bulk; ENTROPY, TM103796, MIL5J). No note is given for immiscible
  systems: no open source was read for one.
- **Links.** System page of the pair; Alloy Design solubility map of the base (`#/design?s=Ti`); the
  multicomponent designer prefilled with the base and 5 at.% of each ticked element (`#/design?f=...`, a
  starting point, not a recommendation); Alloy Space; Phase Maps when a ternary exists, with the caveat that
  those maps are binary extrapolations that were no better than the majority guess in the site's validation.
- **Measured titanium alloys** nearest to a composition (sum of absolute wt.% differences), static properties
  only. No such set is pinned for the other bases, and the page says so.
- **Statement on the page:** COMPASS predicts phase behaviour, not the strength of a new alloy.

## 6. Verification

`scripts/verify_machine.py` is an independent Python re-implementation of every function of
`src/lib/machine.js`. It runs (A) every worked example above with the corrected values, in Python and in the
JavaScript through `scripts/machine_harness.mjs`; (B) 400 seeded input vectors per run across the ten
calculators, comparing every output (6927 values) to 1e-7 relative; (C) with `--mutate`, 56 single-edit mutants
of the JavaScript (wrong exponent, constant, sign or factor; 25 of them in the two bearings), each of which must
be caught. Last run: 304 of 304 worked-example checks, 0 mismatches, 56 of 56 mutants killed. Both verifiers write a stamp shown on the
Data page.

    CUDA_VISIBLE_DEVICES="" python scripts/build_machine.py
    CUDA_VISIBLE_DEVICES="" python scripts/verify_machine_data.py
    CUDA_VISIBLE_DEVICES="" python scripts/verify_machine.py --mutate

## 7. Limits

Room-temperature properties only. Static factors use the low end of each strength range. S/N curves are mean
curves of small polished axial specimens. Stress concentration, surface finish, gear geometry factors and
spring-wire allowables are the user's inputs, as are the ratings and factors of a rolling bearing and the
limits of a journal bearing. Welds, threads in the members, fretting at fits, residual
stresses, creep, corrosion, impact and tolerances are outside the model. A passing verdict here is a reason
to look at a material, not a design release.
