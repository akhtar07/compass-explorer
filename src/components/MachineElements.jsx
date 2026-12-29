import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Cog, AlertTriangle, ArrowRight, Box, Check, X, Info, FlaskConical, Minus, BookOpen } from 'lucide-react'
import { useApp } from '../lib/app'
import { FAMILIES, FAM, famColor, lo, hi, fmtNum } from '../lib/design'
import { CALC, END_FIXITY, columnStress, diskStress, lameR, lameT, snReversed, weibullFactor } from '../lib/machine'
import { CLASS_COLOR, CLASS_LABEL } from '../lib/util'
import { FamilyLegend, BasisBadge, Marker } from './EngChart'
import { Ev, PredSet } from './Evidence'
import { Disclaimer, DesignSkeleton, MaterialCard, useEngmat } from './DesignPages'
import { PartCostStat, CostNote } from './Cost'
import { BASE_OF, alloFlag } from '../lib/thread'
import { KIND, PTYPE } from '../lib/windows'
import { pct } from './SolubilityPanel'

const Machine3D = lazy(() => import('./Machine3D'))   // three.js: fetched only when a 3D view is shown

// ---------------------------------------------------------------------------------------------------------------------
// Element descriptions. Inputs: [key, label, unit, default, factor to SI, options]. Every formula behind an output is in
// src/lib/machine.js with its source tag; docs/MACHINE_ELEMENTS.md lists source, page and derivation.
const MM = 1e-3, MPA = 1e6, GPA = 1e9
const REL = [[0.5, '50 % (mean)'], [0.9, '90 %'], [0.99, '99 %'], [0.999, '99.9 %'], [0.9999, '99.99 %']]
const FAT = [   // shared by every element that has a fatigue check
  ['N', 'Design life', 'cycles', 1e7, 1, { fat: true, step: 'any', help: 'The fatigue strength is taken at this life. Steel estimate: constant from 10⁶ cycles.' }],
  ['ka', 'Surface factor k_a', '', 1, 1, { fat: true, step: 0.05, help: 'Enter your own (1 = polished specimen). No open closed form: NASA RP-1123 gives it as a chart by finish (mirror polished, fine ground, machined, hot rolled, as forged); ground finishes lose up to about 10 %.' }],
  ['rel', 'Reliability', '', 0.5, 1, { fat: true, sel: REL, help: 'k_c = 1 − 0.08 z (NASA RP-1123 Table III, 8 % standard deviation of the fatigue limit).' }],
  ['kd', 'Temperature factor k_d', '', 1, 1, { fat: true, step: 0.05, help: 'All strengths here are room-temperature values. For carbon and alloy steel k_d = 1 from −73 to 316 °C (NASA RP-1123); outside that, or for other metals, enter your own.' }],
  ['kmisc', 'Other factors (corrosion, residual stress, press fit)', '', 1, 1, { fat: true, step: 0.05, help: 'Product of the remaining Marin factors. A press-fitted collar alone is 0.3 to 0.5 (NASA RP-1123).' }],
]
const KF = ['Kf', 'Fatigue notch factor K_f', '', 1, 1, { fat: true, step: 0.1, help: 'Enter your own. 1 means no stress raiser, which is optimistic for threads, cross holes, keyways and fillets.' }]
const FS = ['FS', 'Required factor of safety', '', 2, 1, { step: 0.1, help: 'NASA RP-1123: values typically range from 1.3 to 6; below 1.5 is not normally recommended.' }]
const MODES3 = { static: 'Static', reversed: 'Fully reversed', general: 'Mean + alternating' }

const EL = [
  { id: 'shaft', label: 'Shaft', what: 'Round shaft, solid or hollow, under bending moment and torque',
    modes: { static: 'Static (yield)', reversed: 'Reversed bending + steady torque', general: 'Mean + alternating' },
    inputs: [
      ['d', 'Outer diameter d', 'mm', 40, MM, { g: 'Geometry', slide: [5, 200] }], ['di', 'Bore diameter (0 = solid)', 'mm', 0, MM, { g: 'Geometry', min: 0 }], ['L', 'Length', 'mm', 400, MM, { g: 'Geometry' }],
      ['M', 'Bending moment M', 'N·m', 400, 1, { g: 'Loads', modes: ['static', 'reversed'], slide: [0, 3000] }], ['T', 'Torque T', 'N·m', 600, 1, { g: 'Loads', modes: ['static', 'reversed'], slide: [0, 3000] }],
      ['F', 'Axial force', 'kN', 0, 1e3, { g: 'Loads', modes: ['static'], min: 0 }],
      ['Mm', 'Mean moment M_m', 'N·m', 100, 1, { g: 'Loads', modes: ['general'], min: 0 }], ['Ma', 'Alternating moment M_a', 'N·m', 400, 1, { g: 'Loads', modes: ['general'], min: 0 }],
      ['Tm', 'Mean torque T_m', 'N·m', 600, 1, { g: 'Loads', modes: ['general'], min: 0 }], ['Ta', 'Alternating torque T_a', 'N·m', 100, 1, { g: 'Loads', modes: ['general'], min: 0 }],
      FS,
      ['crit', 'Fatigue criterion', '', 'goodman', 1, { fat: true, sel: [['goodman', 'Modified Goodman (RP-1123 eq. 18)'], ['elliptic', 'ASME elliptic (RP-1123 eq. 17)']] }],
      ['Kt', 'K_t in bending', '', 1.7, 1, { fat: true, step: 0.1, help: 'Theoretical stress concentration factor of the fillet, groove or hole: enter it from the standard charts (Peterson). No open closed-form fit exists.' }],
      ['Kts', 'K_t in torsion', '', 1.4, 1, { fat: true, step: 0.1 }],
      ['rNotch', 'Notch root radius', 'mm', 2, MM, { fat: true, step: 0.1 }],
      ['sqrtA', 'Neuber constant √A', 'mm^½', 0, Math.sqrt(MM), { fat: true, step: 0.01, min: 0, help: 'q = 1 / (1 + √(A/r)), K_f = 1 + q (K_t − 1) (NACA TN 2805 eq. 1). 0 gives q = 1, the conservative choice. For steels √A falls with tensile strength (TN 2805 Fig. 3: about 0.7 mm^½ at 350 MPa to near 0 at 1700 MPa); read it there.' }],
      ...FAT],
    outs: [['sig_nom', 'Bending stress (peak)', 'MPa', MPA], ['tau_nom', 'Torsional shear stress (peak)', 'MPa', MPA], ['sig_ef', 'von Mises stress (peak)', 'MPa', MPA], ['twist', 'Twist over the length', '°', Math.PI / 180],
      ['Kf', 'K_f bending', '', 1], ['Kfs', 'K_f torsion', '', 1], ['kb', 'Size factor k_b', '', 1], ['kc', 'Reliability factor k_c', '', 1], ['S_spec', 'Specimen fatigue strength at N', 'MPa', MPA], ['sig_f', 'Corrected fatigue strength of the shaft', 'MPa', MPA],
      ['n_goodman', 'FoS, modified Goodman', '', 1], ['n_elliptic', 'FoS, ASME elliptic', '', 1], ['d_req_static', 'Diameter for the required FoS, yield', 'mm', MM], ['d_req_fatigue', 'Diameter for the required FoS, fatigue', 'mm', MM]],
    fos: [['n_static', 'yield'], ['n_fatigue', 'fatigue']], sweep: ['d', 'M', 'T', 'Ma', 'Tm', 'Kt'], loadKeys: ['M', 'T', 'Mm', 'Ma', 'Tm', 'Ta', 'F'],
    src: 'S. H. Loewenthal, Design of Power-Transmitting Shafts, NASA RP-1123 (1984), eqs. 3 to 6, 17 to 22, 24; notch sensitivity: Kuhn and Hardrath, NACA TN 2805 (1952), eq. 1' },
  { id: 'spring', label: 'Spring', what: 'Helical compression spring of round wire',
    modes: { static: 'Static', reversed: 'Load cycles 0 to P_max', general: 'Load cycles P_min to P_max' },
    inputs: [
      ['d', 'Wire diameter d', 'mm', 4, MM, { g: 'Geometry', slide: [0.5, 20], step: 0.1 }], ['D', 'Mean coil diameter D', 'mm', 32, MM, { g: 'Geometry', slide: [5, 200] }], ['Na', 'Active coils', '', 8, 1, { g: 'Geometry', step: 0.5 }],
      ['nEnd', 'Inactive end coils', '', 2, 1, { g: 'Geometry', sel: [[2, '2 (squared ends)'], [1, '1'], [0, '0 (plain ends)']] }], ['L0', 'Free length', 'mm', 90, MM, { g: 'Geometry' }],
      ['alpha', 'End condition (buckling)', '', 0.5, 1, { g: 'Geometry', sel: [[0.5, 'both ends on parallel plates'], [0.707, 'one plate, one pivot'], [1, 'both pivoted'], [2, 'one end free']] }],
      ['Pmax', 'Maximum load', 'N', 400, 1, { g: 'Loads', slide: [0, 3000] }], ['Pmin', 'Minimum load', 'N', 100, 1, { g: 'Loads', modes: ['general'], min: 0 }],
      ['factor', 'Stress correction', '', 'wahl', 1, { g: 'Loads', sel: [['wahl', 'Wahl'], ['berg', 'Bergsträsser']] }],
      ['tauAllow', 'Allowable shear stress (optional)', 'MPa', '', MPA, { g: 'Allowables you enter', opt: true, help: 'Overrides the estimate σ_y/√3 for every material. Spring-wire allowables are not in an open numeric source.' }],
      ['Sse', 'Torsional endurance limit (optional)', 'MPa', '', MPA, { g: 'Allowables you enter', opt: true, fat: true, help: 'Overrides the estimate from each material’s fatigue data (σ_f/√3).' }],
      ['Ssu', 'Ultimate shear strength (optional)', 'MPa', '', MPA, { g: 'Allowables you enter', opt: true, fat: true, help: 'Overrides σ_u/√3.' }],
      FS, ...FAT],
    outs: [['C', 'Spring index C = D/d', '', 1], ['K', 'Stress correction factor', '', 1], ['tau_max', 'Shear stress at P_max', 'MPa', MPA], ['rate', 'Spring rate', 'N/mm', 1e3], ['defl', 'Deflection at P_max', 'mm', MM],
      ['L_load', 'Length at P_max', 'mm', MM], ['Ls', 'Solid height', 'mm', MM], ['clash', 'Travel left before solid', 'mm', MM], ['P_solid', 'Load at solid height', 'N', 1], ['tau_solid', 'Shear stress at solid height', 'MPa', MPA],
      ['energy', 'Stored energy at P_max', 'J', 1], ['tau_a', 'Alternating shear stress', 'MPa', MPA], ['tau_m', 'Mean shear stress', 'MPa', MPA], ['S_se', 'Torsional fatigue strength used', 'MPa', MPA],
      ['defl_cr', 'Buckling deflection (approximate)', 'mm', MM], ['L0_stable', 'Free length below which it cannot buckle', 'mm', MM], ['wire', 'Wire length', 'mm', MM]],
    fos: [['n_static', 'yield in shear'], ['n_fatigue', 'fatigue'], ['n_buckle', 'buckling']], sweep: ['d', 'D', 'Na', 'Pmax'], loadKeys: ['Pmax', 'Pmin'],
    src: 'Astronautic Structures Manual vol. 1, NASA TM X-73305 (1975), section B3, eqs. 1 to 5 (Wahl factor); Čakmak et al., Engineering Modelling 35 (2022) 57, eq. 8b, CC BY 4.0 (Bergsträsser factor). Buckling: Haringx form, derived, not from an open source' },
  { id: 'bolt', label: 'Bolted joint', what: 'One preloaded bolt clamping members, external load along the bolt axis',
    modes: { static: 'Static', reversed: 'Load cycles 0 to P_max', general: 'Load cycles P_min to P_max' },
    inputs: [
      ['D', 'Nominal diameter D', 'mm', 10, MM, { g: 'Geometry', slide: [3, 40] }], ['p', 'Thread pitch', 'mm', 1.5, MM, { g: 'Geometry', step: 0.05 }], ['L', 'Grip length', 'mm', 30, MM, { g: 'Geometry', slide: [5, 200] }],
      ['config', 'Joint', '', 'nut', 1, { g: 'Geometry', sel: [['nut', 'through bolt with nut'], ['tapped', 'bolt threaded into the last part']] }],
      ['Ej', 'Member modulus E_j', 'GPa', 200, GPA, { g: 'Geometry', help: 'Stacked parts: E_j = L / Σ(l_i/E_i) (NASA TM-106943 eq. 45).' }],
      ['T', 'Tightening torque', 'N·m', 40, 1, { g: 'Preload', slide: [1, 300] }],
      ['K', 'Nut factor K', '', 0.2, 1, { g: 'Preload', step: 0.01, help: 'T = K D P. NASA RP-1228: 0.2 is commonly assumed, 0.15 is more realistic for steel on steel; NASA TM-106943: 0.11 to 0.15 lubricated.' }],
      ['u', 'Preload uncertainty u', '', 0.25, 1, { g: 'Preload', step: 0.05, help: '±25 % for a hand torque wrench on a lubricated fastener, ±5 % for load-sensing bolts (NASA TM-106943).' }],
      ['relax', 'Embedding relaxation', '', 0.05, 1, { g: 'Preload', step: 0.01 }],
      ['Pmax', 'External load per bolt', 'kN', 8, 1e3, { g: 'Loads', slide: [0, 80] }], ['Pmin', 'Minimum external load', 'kN', 2, 1e3, { g: 'Loads', modes: ['general'], min: 0 }],
      ['nl', 'Loading-plane factor n', '', 0.5, 1, { g: 'Loads', step: 0.05, help: 'Distance between the loading planes over the joint thickness: 0.5 for load applied at mid-thickness of each member, 1 for load applied under head and nut (NASA TM-106943 eq. 18).' }],
      ['SFsep', 'Required factor against separation', '', 1.2, 1, { g: 'Loads', step: 0.1, help: '1.2 structural, 1.4 pressure systems (NASA TM-106943).' }],
      FS, KF, ...FAT],
    outs: [['At', 'Tensile stress area', 'mm²', 1e-6], ['P0', 'Nominal preload T/(K D)', 'kN', 1e3], ['P0min', 'Minimum preload', 'kN', 1e3], ['P0max', 'Maximum preload', 'kN', 1e3], ['pre_frac', 'Maximum preload / yield load', '%', 0.01],
      ['Kb', 'Bolt stiffness', 'kN/mm', 1e6], ['Kj', 'Member stiffness', 'kN/mm', 1e6], ['phi', 'Stiffness (load) factor φ', '', 1], ['dPb', 'Bolt load increase', 'kN', 1e3], ['Pb', 'Total bolt load', 'kN', 1e3], ['sig_b', 'Bolt stress', 'MPa', MPA],
      ['P_sep', 'Clamp load lost to the external load', 'kN', 1e3], ['n_ult', 'Load factor to tensile strength', '', 1], ['sig_a', 'Alternating bolt stress', 'MPa', MPA], ['sig_m', 'Mean bolt stress', 'MPa', MPA], ['S_e', 'Corrected fatigue strength', 'MPa', MPA]],
    fos: [['n_static', 'yield (on external load)'], ['n_sep', 'separation'], ['n_fatigue', 'fatigue (on alternating stress)']], sweep: ['T', 'D', 'L', 'Pmax'], loadKeys: ['Pmax', 'Pmin'], sepKey: 'n_sep',
    src: 'J. A. Chambers, Preloaded Joint Analysis Methodology for Space Flight Systems, NASA TM-106943 (1995), eqs. 1, 4, 11 to 17, 29 to 33, 44, 67, 68; R. T. Barrett, Fastener Design Manual, NASA RP-1228 (1990). Bolt fatigue: derived from these and the Goodman line' },
  { id: 'cylinder', label: 'Thick cylinder', what: 'Thick-walled cylinder under internal and external pressure (Lamé)',
    modes: { static: 'Static', reversed: 'Pressure cycles 0 to p_i', general: 'Pressure cycles p_min to p_i' },
    inputs: [
      ['a', 'Inner radius a', 'mm', 50, MM, { g: 'Geometry', slide: [5, 300] }], ['b', 'Outer radius b', 'mm', 75, MM, { g: 'Geometry', slide: [6, 400] }], ['L', 'Length', 'mm', 500, MM, { g: 'Geometry' }],
      ['closed', 'Ends', '', true, 1, { g: 'Geometry', sel: [[true, 'closed (axial stress)'], [false, 'open']] }],
      ['pi', 'Internal pressure p_i', 'MPa', 60, MPA, { g: 'Loads', slide: [0, 400] }], ['po', 'External pressure p_o', 'MPa', 0, MPA, { g: 'Loads', min: 0 }], ['piMin', 'Minimum internal pressure', 'MPa', 10, MPA, { g: 'Loads', modes: ['general'], min: 0 }],
      FS, KF, ...FAT],
    outs: [['st_a', 'Hoop stress at the bore', 'MPa', MPA], ['st_b', 'Hoop stress at the outside', 'MPa', MPA], ['sr_a', 'Radial stress at the bore', 'MPa', MPA], ['sz', 'Axial stress', 'MPa', MPA], ['tau_max', 'Maximum shear stress', 'MPa', MPA],
      ['vm', 'von Mises stress (largest)', 'MPa', MPA], ['thin', 'Radius / wall thickness', '', 1], ['vm_alt', 'Alternating von Mises stress, bore', 'MPa', MPA], ['vm_mean', 'Mean von Mises stress, bore', 'MPa', MPA], ['S_e', 'Corrected fatigue strength', 'MPa', MPA]],
    fos: [['n_static', 'yield (von Mises)'], ['n_fatigue', 'fatigue']], sweep: ['b', 'a', 'pi'], loadKeys: ['pi', 'po', 'piMin'], dist: true,
    src: 'Lamé equations: Stress Analysis Manual AFFDL-TR-69-42 (1969), eqs. 8-35, 8-37 to 8-43, with its misprinted eq. 8-36 replaced by the standard form (cross-checked against Wikipedia, "Cylinder stress"). von Mises at the bore and the fatigue check: derived' },
  { id: 'fit', label: 'Shrink fit', what: 'Hub pressed or shrunk on a shaft; the material list is for the hub',
    modes: { static: 'Static' },
    inputs: [
      ['R', 'Interface radius R', 'mm', 25, MM, { g: 'Geometry', slide: [5, 150] }], ['C', 'Hub outer radius', 'mm', 50, MM, { g: 'Geometry', slide: [6, 300] }], ['A', 'Shaft bore radius (0 = solid)', 'mm', 0, MM, { g: 'Geometry', min: 0 }], ['Lf', 'Fit length', 'mm', 40, MM, { g: 'Geometry' }],
      ['delta', 'Radial interference δ', 'µm', 20, 1e-6, { g: 'Fit', slide: [1, 100], help: 'Radial: half the diametral interference. Surface flattening and thermal growth are not included.' }],
      ['Es', 'Shaft modulus', 'GPa', 200, GPA, { g: 'Fit' }], ['nus', 'Shaft Poisson ratio', '', 0.3, 1, { g: 'Fit', step: 0.01 }], ['nuh', 'Hub Poisson ratio', '', 0.3, 1, { g: 'Fit', step: 0.01, help: 'Poisson ratios are not in the materials data: enter them.' }],
      ['mu', 'Friction coefficient', '', 0.15, 1, { g: 'Fit', step: 0.01, help: 'Enter your own; no open source table is used.' }], ['Treq', 'Torque to transmit (optional)', 'N·m', '', 1, { g: 'Fit', opt: true }],
      FS],
    outs: [['p', 'Interface pressure', 'MPa', MPA], ['st_hub', 'Hub hoop stress at the bore', 'MPa', MPA], ['vm_hub', 'Hub von Mises stress at the bore', 'MPa', MPA], ['st_shaft', 'Shaft hoop stress', 'MPa', MPA],
      ['T_cap', 'Torque the fit can carry', 'N·m', 1], ['F_cap', 'Axial force the fit can carry', 'kN', 1e3]],
    fos: [['n_static', 'hub yield'], ['n_slip', 'slip']], sweep: ['delta', 'C', 'R'], loadKeys: ['delta'],
    src: 'Stress Analysis Manual AFFDL-TR-69-42 (1969), eqs. 9-36 to 9-38 and p. 9-39 (plane stress). Torque capacity: derived (friction on the fit surface)' },
  { id: 'disk', label: 'Flywheel', what: 'Rotating disk of uniform thickness: stresses and stored energy',
    modes: { static: 'Constant speed', reversed: 'Speed cycles 0 to maximum', general: 'Speed cycles between two speeds' },
    inputs: [
      ['shape', 'Shape', '', 'pierced', 1, { g: 'Geometry', sel: [['solid', 'solid disk'], ['pierced', 'disk with a central hole'], ['rim', 'thin rim']] }],
      ['b', 'Outer radius b', 'mm', 200, MM, { g: 'Geometry', slide: [20, 1000] }], ['a', 'Inner radius a', 'mm', 30, MM, { g: 'Geometry', shapes: ['pierced', 'rim'] }], ['t', 'Thickness', 'mm', 30, MM, { g: 'Geometry' }],
      ['nu', 'Poisson ratio', '', 0.3, 1, { g: 'Geometry', step: 0.01 }],
      ['rpm', 'Speed', 'rpm', 6000, 1, { g: 'Loads', slide: [100, 40000] }], ['rpmMin', 'Minimum speed', 'rpm', 2000, 1, { g: 'Loads', modes: ['general'], min: 0 }],
      FS, KF, ...FAT],
    outs: [['tip', 'Rim speed', 'm/s', 1], ['sig_max', 'Maximum stress', 'MPa', MPA], ['Ks', 'Shape factor K_s', '', 1], ['KE', 'Kinetic energy', 'kJ', 1e3], ['e_mass', 'Energy per mass at this speed', 'kJ/kg', 1e3],
      ['e_limit', 'Energy per mass at the yield limit, K_s σ_y/ρ', 'kJ/kg', 1e3], ['rpm_yield', 'Speed at which yield starts', 'rpm', 1], ['sig_a', 'Alternating stress', 'MPa', MPA], ['sig_m', 'Mean stress', 'MPa', MPA], ['S_e', 'Corrected fatigue strength', 'MPa', MPA]],
    fos: [['n_static', 'yield'], ['n_fatigue', 'fatigue']], sweep: ['rpm', 'b', 'a'], loadKeys: ['rpm', 'rpmMin'], dist: true, rank: 'e_limit',
    src: 'Kirk, Studer and Evans, Mechanical Capacitor, NASA TN D-8185 (1976), appendix B and Table 2 (pierced disk, thin rim, K_s, energy = K_s σ/γ). Solid disk and the stress distribution: classical plane-stress solution, derived' },
  { id: 'column', label: 'Column', what: 'Straight column under a central compressive load: Euler and Johnson',
    modes: { static: 'Static' },
    inputs: [
      ['section', 'Section', '', 'round', 1, { g: 'Geometry', sel: [['round', 'solid round'], ['tube', 'round tube'], ['rect', 'rectangle']] }],
      ['d', 'Diameter d', 'mm', 30, MM, { g: 'Geometry', sections: ['round', 'tube'], slide: [3, 200] }], ['di', 'Inner diameter', 'mm', 22, MM, { g: 'Geometry', sections: ['tube'] }],
      ['bw', 'Width', 'mm', 40, MM, { g: 'Geometry', sections: ['rect'] }], ['h', 'Thickness', 'mm', 20, MM, { g: 'Geometry', sections: ['rect'] }],
      ['L', 'Length', 'mm', 1000, MM, { g: 'Geometry', slide: [50, 5000] }],
      ['C', 'End fixity', '', 1, 1, { g: 'Geometry', sel: END_FIXITY.map(([n, c]) => [c, `${n} (C = ${c})`]), help: 'Coefficient of constraint, L′ = L/√C (AFFDL-TR-69-42 Table 2-1). Real ends are never fully fixed: in normal practice C is below 2.' }],
      ['P', 'Compressive load', 'kN', 40, 1e3, { g: 'Loads', slide: [0, 1000] }],
      FS],
    outs: [['A', 'Section area', 'mm²', 1e-6], ['rg', 'Least radius of gyration', 'mm', MM], ['Le', 'Effective length L′', 'mm', MM], ['slender', 'Slenderness L′/ρ', '', 1], ['s_cr', 'Transition slenderness', '', 1],
      ['sig', 'Applied stress', 'MPa', MPA], ['F_euler', 'Euler stress', 'MPa', MPA], ['F_col', 'Column failing stress', 'MPa', MPA], ['P_cr', 'Critical load', 'kN', 1e3], ['n_squash', 'FoS against yield in compression', '', 1], ['P_euler', 'Euler load', 'kN', 1e3]],
    fos: [['n_static', 'buckling'], ['n_euler', 'elastic buckling only']], sweep: ['d', 'L', 'P', 'h'], loadKeys: ['P'], curve: true, noFat: 'Not a fatigue case: a column fails by instability, so only the static check applies.',
    src: 'Stress Analysis Manual AFFDL-TR-69-42 (1969), eqs. 2-1, 2-2, 2-10, 2-12 and Table 2-1; MIL-HDBK-5J sections 1.3.8 and 1.6.2' },
  { id: 'gear', label: 'Spur gear', what: 'Spur gear pair: tooth bending (Lewis) and contact (Hertz) stress of the pinion',
    modes: { static: 'Static (peak torque)', general: 'One direction (repeated tooth load)', reversed: 'Idler (reversed tooth load)' },
    inputs: [
      ['m', 'Module', 'mm', 3, MM, { g: 'Geometry', step: 0.25, slide: [0.5, 12] }], ['N1', 'Pinion teeth', '', 24, 1, { g: 'Geometry', step: 1 }], ['N2', 'Gear teeth', '', 60, 1, { g: 'Geometry', step: 1 }],
      ['phi', 'Pressure angle', '°', 20, 1, { g: 'Geometry', sel: [[14.5, '14.5°'], [20, '20°'], [25, '25°']] }], ['F', 'Face width', 'mm', 30, MM, { g: 'Geometry', slide: [3, 150], help: 'NASA RP-1152: keep it between three and four times the circular pitch, and below twice the pitch diameter.' }],
      ['T', 'Pinion torque', 'N·m', 80, 1, { g: 'Loads', slide: [1, 2000] }], ['rpm', 'Pinion speed', 'rpm', 1500, 1, { g: 'Loads' }],
      ['Y', 'Lewis form factor Y (or J)', '', 0.35, 1, { g: 'Factors you enter', step: 0.01, help: 'No open table or closed form exists. Y is a function of tooth proportions, not size; it rises with tooth number and pressure angle. The AGMA geometry factor J also contains fillet stress concentration and load sharing. Take the value from your gear standard.' }],
      ['Ka', 'Application factor K_a', '', 1, 1, { g: 'Factors you enter', step: 0.05, help: 'Shock from the power source and the driven machine; 1 for uniform loading. From your gear standard.' }],
      ['Km', 'Load-distribution factor K_m', '', 1, 1, { g: 'Factors you enter', step: 0.05, help: 'Uneven load across the face: normally about 1 to 2 (NASA RP-1152).' }],
      ['Kv', 'Dynamic factor K_v', '', 1, 1, { g: 'Factors you enter', step: 0.05, help: 'Divides the load capacity: 1 for static or very accurate teeth, lower with speed and tooth error. Chart only in the open source (NASA RP-1152 Fig. 25); it is not meant for lightly loaded or resonant gears.' }],
      ['Ks', 'Size factor K_s', '', 1, 1, { g: 'Factors you enter', step: 0.05, help: '1 is recommended for spur gears (NASA RP-1152).' }],
      ['sigHallow', 'Allowable contact stress (optional)', 'MPa', '', MPA, { g: 'Allowables you enter', opt: true, help: 'For orientation only (NASA RP-1152): about 590 MPa for low-alloy steel that is not heat treated, 1240 to 1380 MPa for case-carburized aircraft gears.' }],
      ['Sat', 'Allowable bending stress (optional)', 'MPa', '', MPA, { g: 'Allowables you enter', opt: true, help: 'From your gear standard. 70 % of it is used for an idler (NASA RP-1152).' }],
      ['E2', 'Gear modulus (optional)', 'GPa', '', GPA, { g: 'Allowables you enter', opt: true, help: 'Empty: the gear is the same material as the pinion.' }], ['nu', 'Poisson ratio', '', 0.3, 1, { g: 'Allowables you enter', step: 0.01 }],
      FS, KF, ...FAT],
    outs: [['Wt', 'Tangential tooth load', 'N', 1], ['WN', 'Normal tooth load', 'N', 1], ['vel', 'Pitch-line velocity', 'm/s', 1], ['power', 'Power', 'kW', 1e3], ['mc', 'Contact ratio', '', 1], ['Sb', 'Tooth bending stress', 'MPa', MPA],
      ['sigH', 'Contact (Hertz) stress at the pitch point', 'MPa', MPA], ['n_at', 'Entered allowable / bending stress', '', 1], ['sig_a', 'Alternating bending stress', 'MPa', MPA], ['sig_m', 'Mean bending stress', 'MPa', MPA], ['S_e', 'Corrected fatigue strength', 'MPa', MPA]],
    fos: [['n_static', 'tooth yield'], ['n_fatigue', 'bending fatigue'], ['n_contact', 'contact (load, vs entered allowable)']], sweep: ['F', 'm', 'T', 'N1'], loadKeys: ['T'],
    src: 'Coy, Townsend and Zaretsky, Gearing, NASA RP-1152 (1985), eqs. 50 to 53, 67 to 70; Savage, Coy and Townsend, The Optimal Design of Standard Gearsets (NASA, 1983), eq. 48; AFFDL-TR-69-42 sample problem 11.6. Bending fatigue from the materials layer: derived, and it ignores case hardening' },
  // The two bearings take no material from the materials layer (noMat): the result is one calculation, shown without the material list and the alloy panel.
  { id: 'rolling', label: 'Rolling bearing', noMat: true, modeLabel: 'Bearing type', what: 'Ball or roller bearing: rating life and static safety from the load ratings of the bearing, which you enter',
    modes: { ball: 'Ball bearing (p = 3)', roller: 'Roller bearing (p = 10/3)' },
    inputs: [
      ['Fr', 'Radial load F_r', 'kN', 8.9, 1e3, { g: 'Loads and speed', slide: [0.1, 60] }], ['Fa', 'Axial load F_a', 'kN', 0, 1e3, { g: 'Loads and speed', min: 0 }], ['rpm', 'Speed', 'rpm', 3820, 1, { g: 'Loads and speed', slide: [10, 20000] }],
      ['C', 'Basic dynamic load rating C', 'kN', 50, 1e3, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', ph: true, help: 'The load the bearing carries for one million inner-race revolutions with a 90 % chance of survival (NASA RP-1105). It belongs to one bearing of one maker: take it from the catalogue. The rating standard (ISO 281) and catalogues are not open sources, so no rating is stored here; the starting value is a placeholder.' }],
      ['X', 'Radial factor X', '', 1, 1, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', step: 0.01, min: 0, help: 'P = X F_r + Y F_a. X and Y depend on the bearing type and on the ratio of axial to radial load; the open sources give no values ("Factors X and Y are given in bearing manufacturers\' catalogs for specific bearings", NASA RP-1105). X = 1, Y = 0 is a purely radial load.' }],
      ['Y', 'Axial (thrust) factor Y', '', 0, 1, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', step: 0.01, min: 0, help: 'From the catalogue of your bearing, for your ratio of axial to radial load. With Y = 0 the axial load is ignored.' }],
      ['a23', 'Life factors a_2 · a_3', '', 1, 1, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', step: 0.1, help: 'Product of the material-and-processing factor and the operating-conditions (lubrication) factor; 1 gives the basic rating life. Orientation only (NASA RP-1105): vacuum-melted steels have reached 3 to 8 times the catalogue life of air-melted AISI 52100; a thin lubricant film (film thickness below about three times the surface roughness) lowers the life. No open source gives values that can be applied without the maker.' }],
      ['C0', 'Basic static load rating C_0 (optional)', 'kN', '', 1e3, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', opt: true, help: 'The static load that leaves a permanent deformation of 0.0001 of the rolling-element diameter (NASA RP-1105; NASA SP-38). From the catalogue.' }],
      ['P0', 'Static equivalent load P_0 (optional)', 'kN', '', 1e3, { g: 'Ratings and factors you enter (from the catalogue of your bearing)', opt: true, help: 'The largest load on the bearing while it stands still or turns slowly, with the static factors of your catalogue. Empty: the dynamic equivalent load P is used, which is not the same thing when there is an axial load.' }],
      ['Lreq', 'Required life', 'h', 10000, 1, { g: 'Target', slide: [100, 100000] }],
      ['rel', 'Reliability', '', 0.9, 1, { g: 'Target', sel: [[0.5, '50 % (median life)'], [0.9, '90 % (L10, the rating life)'], [0.95, '95 %'], [0.99, '99 %'], [0.999, '99.9 %']], help: 'Share of a large group of identical bearings that reaches the life. The ratings are defined at 90 %.' }],
      ['e', 'Weibull slope e', '', 0, 1, { g: 'Target', sel: [[0, 'Lundberg–Palmgren: 10/9 ball, 9/8 roller'], [1.5, '1.5 (roller bearings in NASA RP-1152)'], [1, '1 (wide scatter)'], [2, '2 (narrow scatter)']], help: 'Scatter of the lives. Lundberg and Palmgren assumed 1.11 for ball and 1.125 for roller bearings; most bearing life data lie between 1 and 2 (NASA/TP-2013-215305). NASA RP-1152 uses 3/2 for cylindrical and tapered roller bearings.' }],
      ['nb', 'Identical bearings that must all survive', '', 1, 1, { g: 'Target', step: 1, help: 'Strict series: the first failure ends the life of the set (NASA/TP-2013-215305 eq. 47). 1 = a single bearing.' }],
      ['s0req', 'Required static safety C_0 / P_0', '', 1, 1, { g: 'Target', step: 0.1, help: 'NASA RP-1105: avoid a static load above C_0, that is a ratio of at least 1. Higher values for quiet running or shock are the maker\'s guidance and are not in an open source.' }],
      ['db', 'Bore', 'mm', 40, MM, { g: 'Envelope (for the drawing only: it does not enter the life)', slide: [5, 300] }], ['Do', 'Outside diameter', 'mm', 90, MM, { g: 'Envelope (for the drawing only: it does not enter the life)', slide: [10, 500] }],
      ['B', 'Width', 'mm', 23, MM, { g: 'Envelope (for the drawing only: it does not enter the life)' }], ['Z', 'Rolling elements', '', 9, 1, { g: 'Envelope (for the drawing only: it does not enter the life)', step: 1 }]],
    tiles: [['L10', 'L10, millions of revolutions', '', 1], ['L10_h', 'L10', 'h', 1], ['Lsys_h', 'life at the chosen reliability', 'h', 1], ['C_req', 'C needed for the required life', 'kN', 1e3], ['s0', 'static safety C_0 / P_0', '', 1]],
    outs: [['P', 'Equivalent dynamic load P = X F_r + Y F_a', 'kN', 1e3], ['CP', 'C / P', '', 1], ['p', 'Load-life exponent p', '', 1], ['L10', 'Basic rating life L10', '10⁶ rev', 1], ['L10_h', 'Basic rating life L10', 'h', 1],
      ['e', 'Weibull slope used', '', 1], ['a1', 'Reliability factor a_1 (Weibull)', '', 1], ['Lna', 'Life of one bearing at the chosen reliability, with a_2 a_3', '10⁶ rev', 1], ['Lna_h', 'Life of one bearing at the chosen reliability', 'h', 1],
      ['Lsys_h', 'Life of the set at the chosen reliability', 'h', 1], ['L50_h', 'Median life of one bearing (50 %)', 'h', 1], ['L_req', 'Required life', '10⁶ rev', 1], ['C_req', 'C needed for the required life', 'kN', 1e3],
      ['n_load', 'C entered / C needed', '', 1], ['rel_at', 'Chance that the set reaches the required life', '%', 0.01], ['P0', 'Static equivalent load used', 'kN', 1e3], ['s0', 'Static safety C_0 / P_0', '', 1]],
    plots: [{ id: 'life', label: 'Life', ys: [['L10_h', 'L10 (90 %)'], ['Lsys_h', 'chosen level']], yLabel: 'Life (h)', logY: true, hline: 'Lreq', note: 'Life against one input, logarithmic scale; all other inputs stay as entered. “Chosen level” is the life at the reliability you chose, with a_2 a_3 and the number of bearings. The dashed line is the required life, the dotted line the current value.' },
      { id: 'creq', label: 'Required C', ys: [['C_req', 'C needed']], scale: 1e3, yLabel: 'C needed (kN)', hline: 'C', hscale: 1e3, hname: 'C entered', note: 'Dynamic load rating needed for the required life at the chosen reliability. The dashed line is the rating you entered.' }],
    sweep: ['Fr', 'Fa', 'rpm', 'C'], fos: [], loadKeys: [],
    noteSketch: 'Schematic: ring and rolling-element sizes are drawn, not computed.', note3d: 'Schematic: bore, outside diameter, width and number of rolling elements are yours; ring thickness and rolling-element size are drawn, not computed.',
    matNote: ['No material list for a rolling bearing.', 'The rating life comes from the load ratings C and C_0 of one specific bearing. The maker sets them for its steel, heat treatment, internal geometry and finish, and they cannot be computed from the tensile or fatigue properties in the materials layer. That layer also holds no bearing steel (AISI 52100, M-50). Because the rating standards (ISO 281, ISO 76) and the makers’ catalogues are not open, this site stores no C, C_0, X or Y value: they are yours to enter. What the open source says about material is qualitative: the basic dynamic capacity was defined for air-melted AISI 52100 hardened to at least Rockwell C 58, and cleaner (vacuum-melted) steels have run several times longer (NASA RP-1105, section 12.5). That effect belongs in the factor a_2, with the maker’s agreement.'],
    src: 'L10 = (C/P)^p, P = X F_r + Y F_a, L_na = a_1 a_2 a_3 L10 and the Weibull life distribution: E. V. Zaretsky, Rolling Bearing Life Prediction, Theory, and Application, NASA/TP-2013-215305 (2013), eqs. 3, 17, 47, 48, 86; B. J. Hamrock and W. J. Anderson, Rolling-Element Bearings, NASA RP-1105 (1983), section 12. Life in hours, the required C and the static ratio C_0/P_0 are rearrangements (derived)' },
  { id: 'journal', label: 'Journal bearing', noMat: true, modeLabel: 'Load and film', what: 'Full (360°) plain journal bearing running on a hydrodynamic oil film: short-bearing (Ocvirk) solution, with the Petroff no-load friction as a check',
    modes: { static: 'Steady load, full film, one viscosity' },
    inputs: [
      ['d', 'Journal diameter d', 'mm', 41.275, MM, { g: 'Geometry', slide: [5, 300] }], ['l', 'Bearing length l', 'mm', 41.275, MM, { g: 'Geometry', slide: [3, 300] }],
      ['cd', 'Diametral clearance c_d', 'µm', 50.8, 1e-6, { g: 'Geometry', slide: [5, 500], help: 'Bore of the bushing minus the journal diameter, at the running temperature. NACA Report 1157: the clearance at the film temperature is of critical importance; its test bearing went from 0.0033 in cold to 0.0020 in at 197 °F.' }],
      ['mu', 'Oil viscosity μ (at the film temperature)', 'mPa·s', 16.69, 1e-3, { g: 'Oil, speed and load', step: 'any', slide: [1, 300], help: 'Absolute viscosity at the temperature of the film, not of the supply. The model uses one viscosity; the temperature rise of the film is not computed. No oil data are stored: read the value from the data sheet of your oil.' }],
      ['rpm', 'Journal speed', 'rpm', 5000, 1, { g: 'Oil, speed and load', slide: [50, 20000] }], ['W', 'Radial load W', 'kN', 9.786, 1e3, { g: 'Oil, speed and load', slide: [0.05, 100] }],
      ['hreq', 'Smallest film thickness you accept (optional)', 'µm', '', 1e-6, { g: 'Limits you enter (optional)', opt: true, help: 'No open source gives a general value: it depends on the roughness and waviness of both surfaces, on misalignment and on shaft deflection.' }],
      ['pAllow', 'Allowable unit load p (optional)', 'MPa', '', MPA, { g: 'Limits you enter (optional)', opt: true, help: 'Load over projected area l × d that the bushing material accepts. Material-specific vendor data: not available from an open source, so nothing is stored.' }],
      ['pvAllow', 'Allowable p·V (optional)', 'MPa·m/s', '', MPA, { g: 'Limits you enter (optional)', opt: true, help: 'For a plain bushing running without a full film (start, stop, boundary lubrication), makers give a limit on unit load times sliding speed. Material-specific vendor data: not available from an open source.' }]],
    tiles: [['S', 'Sommerfeld number', '', 1], ['n', 'eccentricity ratio', '', 1], ['hmin', 'minimum film thickness', 'µm', 1e-6], ['f', 'friction coefficient', '', 1], ['power', 'friction power loss', 'W', 1]],
    outs: [['p', 'Unit load p = W / (l d)', 'MPa', MPA], ['U', 'Surface speed', 'm/s', 1], ['ld', 'Length / diameter', '', 1], ['S', 'Sommerfeld number S = (μN/p)(d/c_d)²', '', 1], ['Cn', 'Capacity number C_n = S (l/d)²', '', 1],
      ['n', 'Eccentricity ratio n', '', 1], ['hmin', 'Minimum film thickness (c_d/2)(1 − n)', 'µm', 1e-6], ['phi', 'Attitude angle (load line to line of centres)', '°', Math.PI / 180], ['k', 'Peak film pressure / unit load', '', 1], ['pmax', 'Peak film pressure', 'MPa', MPA],
      ['alpha', 'Peak pressure ahead of the load line', '°', Math.PI / 180], ['f0', 'Petroff friction coefficient (no load, centred)', '', 1], ['fr', 'Friction under load / Petroff friction', '', 1], ['f', 'Friction coefficient under load', '', 1], ['T', 'Friction torque', 'N·m', 1],
      ['power0', 'Petroff power loss', 'W', 1], ['power', 'Power loss under load', 'W', 1], ['Qr', 'Oil flow the loaded film needs', 'cm³/s', 1e-6], ['pV', 'p · V', 'MPa·m/s', MPA],
      ['n_long', 'Eccentricity ratio without end leakage (Sommerfeld, comparison only)', '', 1], ['hmin_long', 'Minimum film without end leakage (comparison only)', 'µm', 1e-6]],
    plots: [{ id: 'film', label: 'Film thickness', ys: [['hmin', 'short bearing'], ['hmin_long', 'no end flow']], scale: 1e-6, yLabel: 'Minimum film thickness (µm)', hline: 'hreq', hscale: 1e-6, note: 'Minimum film thickness against one input; all other inputs stay as entered. “No end flow” is the Sommerfeld solution for an infinitely long bearing: it overstates the film of a bearing of ordinary length and is shown for comparison only. The dotted line is the current value.' },
      { id: 'ecc', label: 'Eccentricity', ys: [['n', 'short bearing'], ['n_long', 'no end flow']], yLabel: 'Eccentricity ratio n', note: 'Eccentricity ratio: 0 is a centred journal, 1 is contact.' },
      { id: 'power', label: 'Friction power', ys: [['power', 'under load'], ['power0', 'Petroff']], yLabel: 'Power loss (W)', note: 'Friction power under load and the Petroff value for the centred journal without load.' }],
    sweep: ['rpm', 'W', 'cd', 'mu', 'l'], fos: [], loadKeys: [],
    noteSketch: 'The clearance is drawn far too large so that the eccentric gap can be seen.', note3d: 'The clearance is drawn about a hundred times too large so that the eccentric gap can be seen; eccentricity ratio and attitude angle are the computed ones. Grey: journal.',
    tempNote: ['Viscosity and clearance.', 'Both must be the values at the running temperature of the film. The film heats itself, so a real calculation iterates on temperature; this page does not.'],
    matNote: ['No material list for a journal bearing on a full film.', 'While the oil film carries the load the surfaces do not touch, and in this model only geometry, viscosity, speed and load enter: the answer is the same for every shaft and bushing material. Material decides what happens when the film fails, at start and stop, under shock, with dirt or when the oil supply is lost, and it sets the unit-load and p·V limits. Those limits are maker-specific values for a bushing material; no open source with usable numbers was found, so none is stored and the page does not rank materials. Enter the limits of your bushing above to have them checked.'],
    src: 'G. B. DuBois and F. W. Ocvirk, Analytical Derivation and Experimental Evaluation of Short-Bearing Approximation for Full Journal Bearings, NACA Report 1157 (1953), eqs. 16 to 23, 26, 27 (short bearing; Petroff friction, eq. 22) and eq. 32 (Sommerfeld solution without end flow); F. W. Ocvirk, NACA TN 2808 (1952). Defaults: the report’s own test bearing (model 2). Power loss and p·V: derived' },
]
const ELM = Object.fromEntries(EL.map(e => [e.id, e]))
export const ELSRC = Object.fromEntries(EL.map(e => [e.id, e.src]))   // source line of each element's formulas (the design report cites it)
const FAM_OF_BASE = Object.fromEntries(Object.entries(BASE_OF).map(([f, b]) => [b, f]))
const NO_FATIGUE = { ceramic: 'ceramics and glasses', polymer: 'polymers', wood: 'woods' }
const SERIES = { light: ['#257de0', '#f47230', '#00b894'], dark: ['#338ced', '#e76624', '#00a888'] }   // validated with the dataviz palette validator, both themes
const DASH = ['', '6 3', '2 3']

const defaults = el => Object.fromEntries(el.inputs.map(i => [i[0], i[3]]))
const toSI = (el, raw) => Object.fromEntries(el.inputs.map(([k, , , , u, o]) => { const v = raw[k]; return [k, o?.sel ? v : v === '' || v == null || !isFinite(+v) ? null : +v * u] }))
const shown = (i, raw, mode) => { const o = i[5] || {}; return (!o.modes || o.modes.includes(mode)) && (!o.fat || mode !== 'static') && (!o.shapes || o.shapes.includes(raw.shape)) && (!o.sections || o.sections.includes(raw.section)) }

// material record -> properties in SI, low end of every strength range, high end of density
function matSI(m) {
  const P = m.props, f = (k, s) => (P[k] ? lo(P[k]) * s : null)
  return { sy: FAM[m.family].brittle ? null : f('sy', MPA), su: f('uts', MPA), E: f('E', GPA), G: f('G', GPA), rho: P.rho ? hi(P.rho) * 1000 : null }
}
// which fatigue model a material gets: an explicitly mapped MIL-HDBK-5J curve, else the NASA RP-1123 steel rule, else none
function fatOf(m, MD) {
  if (NO_FATIGUE[m.family]) return { none: `not assessed for fatigue (${NO_FATIGUE[m.family]})` }
  const figs = MD.by_id[m.id]
  if (figs) { const c = MD.curves.find(x => x.fig === figs[0]); return { kind: 'sn', curve: c, map: MD.map.find(x => x.fig === figs[0]), more: figs.slice(1) } }
  if (m.family === 'steel' && m.props.uts) return { kind: 'steel' }
  return { none: m.family === 'steel' ? 'not assessed for fatigue (no tensile strength in the record)' : 'not assessed for fatigue (no open S/N curve is mapped to this record, and no sourced rule exists for this alloy family)' }
}
function evaluate(el, inp, m, MD) {
  const mat = matSI(m), fat = fatOf(m, MD)
  const v = CALC[el.id](inp, mat, fat.none ? null : fat)
  const nS = v.n_static ?? null, fatigueMode = inp.mode !== 'static' && !el.noFat
  const nF = fatigueMode ? v.n_fatigue ?? null : null
  let status, why = ''
  const extra = el.sepKey && v[el.sepKey] != null ? v[el.sepKey] / (inp.SFsep || 1) * inp.FS : Infinity     // separation has its own required factor
  if (nS == null && v.n_euler != null) { status = v.n_euler >= inp.FS ? 'partial' : 'fail'; why = 'elastic buckling only: no yield strength, so crushing is not assessed' }
  else if (nS == null) { status = 'na'; why = FAM[m.family].brittle ? 'brittle: no yield strength (flexural and compressive strength are not used in its place)' : !mat.rho && el.id === 'disk' ? 'no density' : 'a property this check needs is missing' }
  else if (Math.min(nS, extra) < inp.FS) status = 'fail'
  else if (fatigueMode && nF == null) { status = 'static'; why = fat.none || 'fatigue strength not available' }
  else status = !fatigueMode || nF >= inp.FS ? 'pass' : 'fail'
  const gov = Math.min(...[nS ?? v.n_euler, fatigueMode ? nF : null, extra === Infinity ? null : v[el.sepKey]].filter(x => x != null))
  return { m, v, mat, fat, nS, nF, status, why, gov: isFinite(gov) ? gov : null }
}
const ORDER = { pass: 0, partial: 1, static: 2, fail: 3, na: 4 }
// The need of a design brief, evaluated exactly as this page evaluates it (the defaults of the element merged with the
// inputs the brief carries): the inputs as shown, every material record with its status, and the count per family of
// section 7. Used by the design thread (steps 1 and 2), so the numbers there are the numbers of this page.
export function needOf(brief, data, MD) {
  const el = ELM[brief?.el]
  if (!el || !data || !MD) return null
  const mode = el.modes[brief.mode] ? brief.mode : Object.keys(el.modes)[0]
  const d = defaults(el), raw = { ...d, ...Object.fromEntries(Object.entries(brief.in && typeof brief.in === 'object' ? brief.in : {}).filter(([k]) => k in d)) }
  const inp = { ...toSI(el, raw), mode }
  const inputs = el.inputs.filter(i => shown(i, raw, mode)).map(i => ({ k: i[0], label: i[1], unit: i[2], v: i[5]?.sel ? i[5].sel.find(o => o[0] === raw[i[0]])?.[1] ?? raw[i[0]] : raw[i[0]], changed: raw[i[0]] !== d[i[0]], group: i[5]?.g || (i[5]?.fat ? 'Fatigue factors' : 'Target') }))
  let rows = []
  try { rows = el.noMat ? [] : data.materials.map(m => evaluate(el, inp, m, MD)) } catch { rows = [] }
  const fatigueMode = mode !== 'static' && !el.noFat && !el.noMat
  const byFam = FAMILIES.map(f => { const rs = rows.filter(r => r.m.family === f.id); return { f, n: rs.length, pass: rs.filter(r => r.status === 'pass').length, stat: rs.filter(r => r.status === 'static' || r.status === 'partial').length } }).filter(x => x.n)
  return { id: el.id, label: el.label, modeLabel: el.modes[mode], inputs, fatigueMode, FS: inp.FS, rows, byFam, sel: rows.find(r => r.m.id === brief.m) || null, nPass: rows.filter(r => r.status === 'pass').length }
}
export const STATUS_LABEL = { pass: 'pass', partial: 'elastic only', static: 'static only', fail: 'fail', na: 'not assessable' }
const STATUS = { pass: ['pass', '#10b981', Check], partial: ['elastic only', '#f59e0b', Minus], static: ['static only', '#f59e0b', Minus], fail: ['fail', '#ef4444', X], na: ['not assessable', '#94a3b8', Minus] }
function Verdict({ s, title }) {
  const [label, col, I] = STATUS[s]
  return <span className="badge" title={title} style={{ background: `color-mix(in srgb, ${col} 18%, transparent)`, border: `1px solid color-mix(in srgb, ${col} 60%, transparent)`, color: 'var(--text)' }}><I size={10} />{label}</span>
}
const fmtN = n => (n == null ? '–' : n === Infinity ? '> 10⁹' : n === 0 ? '< 10³' : n >= 1e5 ? `${(n / Math.pow(10, Math.floor(Math.log10(n)))).toFixed(1)} × 10^${Math.floor(Math.log10(n))}` : fmtNum(n))
const fmtF = n => (n == null ? '–' : n === Infinity ? '∞' : n > 999 ? '> 999' : n < 0 ? '< 0' : n.toFixed(n < 10 ? 2 : 1))
const FamDot = ({ id, size = 12 }) => { const { theme } = useApp(); return <svg width={size} height={size} className="shrink-0" aria-hidden="true"><Marker shape={FAM[id].shape} x={size / 2} y={size / 2} r={size * 0.3} fill={famColor(id, theme)} stroke="none" /></svg> }
const subTag = m => (m.id.startsWith('mil:') ? `Table ${m.id.slice(4)}` : m.kind === 'fracture record' ? m.cond?.[0] : m.sub || m.cond?.[0] || null)

// ---------------------------------------------------------------------------------------------------------------------
// small line chart (SVG): one y axis, up to three series told apart by colour, dash pattern and an end label; hover gives the values
function LinePlot({ series, xLabel, yLabel, logY, hline, vline, mark, fmtY = fmtF }) {
  const { theme } = useApp()
  const box = useRef(null)
  const [W, setW] = useState(520)
  const [hov, setHov] = useState(null)
  const clip = React.useId().replace(/:/g, '')
  useEffect(() => { const ro = new ResizeObserver(e => setW(Math.max(260, e[0].contentRect.width))); ro.observe(box.current); return () => ro.disconnect() }, [])
  const H = W < 420 ? 230 : 270, pad = { l: 46, r: W < 420 ? 12 : 92, t: 12, b: 34 }
  const cols = SERIES[theme === 'light' ? 'light' : 'dark']
  const ok = y => y != null && isFinite(y) && (!logY || y > 0)
  const all = series.flatMap(s => s.pts.filter(p => ok(p[1])))
  if (!all.length) return <div ref={box} className="text-[12px] text-[var(--dim)] py-10 text-center">Nothing to plot: this check needs a property the selected material does not have.</div>
  const xs = series[0].pts.map(p => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs)
  let y0 = Math.min(...all.map(p => p[1]), hline ?? Infinity), y1 = Math.max(...all.map(p => p[1]), hline ?? -Infinity)
  if (logY) { y0 = Math.pow(10, Math.floor(Math.log10(y0))); y1 = Math.pow(10, Math.ceil(Math.log10(y1))); if (y1 <= y0) y1 = y0 * 10 }
  else { const span = y1 - y0 || Math.abs(y1) || 1; y1 += span * 0.08; y0 = y0 >= 0 && y0 - span * 0.08 < 0 ? 0 : y0 - span * 0.08 }
  if (!logY && y1 > 12 * (hline || 1) && hline != null && all.some(p => p[1] < 4 * hline)) y1 = 12 * hline      // keep the region around the required factor readable
  const sx = x => pad.l + (x - x0) / (x1 - x0 || 1) * (W - pad.l - pad.r)
  const sy = y => (logY ? pad.t + (Math.log10(y1) - Math.log10(Math.max(y, y0))) / (Math.log10(y1) - Math.log10(y0)) * (H - pad.t - pad.b) : pad.t + (y1 - y) / (y1 - y0) * (H - pad.t - pad.b))
  const ticksY = logY ? Array.from({ length: Math.round(Math.log10(y1 / y0)) + 1 }, (_, i) => y0 * Math.pow(10, i)).filter((_, i, a) => a.length <= 7 || i % 2 === 0) : Array.from({ length: 5 }, (_, i) => y0 + (y1 - y0) * i / 4)
  const nX = W < 420 ? 4 : 6, ticksX = Array.from({ length: nX }, (_, i) => x0 + (x1 - x0) * i / (nX - 1))
  const path = s => { let d = '', pen = false; for (const [x, y] of s.pts) { if (!ok(y)) { pen = false; continue } d += `${pen ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`; pen = true } return d }
  const ink = 'var(--text)', dim = 'var(--dim)'
  const move = e => { const r = box.current.getBoundingClientRect(); const px = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; let bi = 0, bd = 1e9; xs.forEach((x, i) => { const dd = Math.abs(sx(x) - px); if (dd < bd) { bd = dd; bi = i } }); setHov(bi) }
  const ends = series.map((s, i) => { const p = [...s.pts].reverse().find(q => ok(q[1])); return p ? { i, y: Math.max(pad.t + 4, sy(p[1])), name: s.name } : null }).filter(Boolean).sort((a, b) => a.y - b.y)
  ends.forEach((e, k) => { if (k && e.y - ends[k - 1].y < 12) e.y = ends[k - 1].y + 12 })
  return (
    <div ref={box} className="relative w-full" onMouseMove={move} onMouseLeave={() => setHov(null)} onTouchStart={move} onTouchMove={move}>
      <svg width={W} height={H} role="img" aria-label={`${yLabel} against ${xLabel}. ${series.map(s => s.name).join(', ')}.`} style={{ display: 'block' }}>
        {ticksY.map((t, i) => <g key={i}><line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke="var(--border)" strokeWidth="1" /><text x={pad.l - 6} y={sy(t) + 3.5} textAnchor="end" fontSize="10.5" fill={dim}>{logY ? `10^${Math.round(Math.log10(t))}` : fmtNum(t)}</text></g>)}
        {ticksX.map((t, i) => <text key={i} x={sx(t)} y={H - pad.b + 14} textAnchor="middle" fontSize="10.5" fill={dim}>{fmtNum(t)}</text>)}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill={dim}>{xLabel}</text>
        <text x={12} y={pad.t + (H - pad.t - pad.b) / 2} textAnchor="middle" fontSize="11" fill={dim} transform={`rotate(-90 12 ${pad.t + (H - pad.t - pad.b) / 2})`}>{yLabel}</text>
        {hline != null && ok(hline) && <g><line x1={pad.l} x2={W - pad.r} y1={sy(hline)} y2={sy(hline)} stroke={ink} strokeWidth="1.2" strokeDasharray="7 4" opacity=".7" /><text x={pad.l + 5} y={sy(hline) - 4} fontSize="10.5" fill={ink}>required {fmtNum(hline)}</text></g>}
        {vline != null && vline >= x0 && vline <= x1 && <line x1={sx(vline)} x2={sx(vline)} y1={pad.t} y2={H - pad.b} stroke={dim} strokeWidth="1" strokeDasharray="2 3" />}
        <clipPath id={clip}><rect x={pad.l} y={pad.t - 1} width={W - pad.l - pad.r} height={H - pad.t - pad.b + 2} /></clipPath>
        <g clipPath={`url(#${clip})`}>{series.map((s, i) => <path key={s.name} d={path(s)} fill="none" stroke={cols[i]} strokeWidth="2" strokeDasharray={DASH[i]} strokeLinejoin="round" />)}</g>
        {mark && ok(mark[1]) && <circle cx={sx(mark[0])} cy={sy(mark[1])} r="5" fill={cols[0]} stroke="var(--panel)" strokeWidth="2" />}
        {W >= 420 && ends.map(e => <text key={e.i} x={W - pad.r + 14} y={e.y + 3.5} fontSize="10.5" fontWeight="600" fill={ink}>{e.name.length > 13 ? e.name.slice(0, 12) + '…' : e.name}</text>)}
        {hov != null && <line x1={sx(xs[hov])} x2={sx(xs[hov])} y1={pad.t} y2={H - pad.b} stroke={ink} strokeWidth="1" opacity=".5" />}
        {hov != null && series.map((s, i) => ok(s.pts[hov]?.[1]) && s.pts[hov][1] <= y1 && <circle key={i} cx={sx(xs[hov])} cy={sy(s.pts[hov][1])} r="4" fill={cols[i]} stroke="var(--panel)" strokeWidth="2" />)}
      </svg>
      {series.length > 1 && <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] mt-1">{series.map((s, i) => <span key={s.name} className="inline-flex items-center gap-1.5"><svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" stroke={cols[i]} strokeWidth="2" strokeDasharray={DASH[i]} /></svg>{s.name}</span>)}</div>}
      {hov != null && (
        <div className="absolute card px-2.5 py-1.5 text-[11px] pointer-events-none z-10" style={{ left: Math.min(Math.max(4, sx(xs[hov]) + 10), W - 168), top: 6, width: 160 }}>
          <div className="text-[var(--dim)]">{xLabel.split(' (')[0]}: <span className="mono" style={{ color: 'var(--text)' }}>{fmtNum(xs[hov])}</span></div>
          {series.map((s, i) => <div key={s.name} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: cols[i] }} /><span className="truncate">{s.name}</span><span className="mono ml-auto">{ok(s.pts[hov]?.[1]) ? fmtY(s.pts[hov][1]) : '–'}</span></div>)}
        </div>)}
      <details className="text-[11px] mt-1"><summary className="cursor-pointer text-[var(--dim)]">Values as a table</summary>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Plotted values"><table className="text-[11px] mono"><thead><tr><th className="text-left font-normal pr-3">{xLabel}</th>{series.map(s => <th key={s.name} className="text-right font-normal pl-3">{s.name}</th>)}</tr></thead>
          <tbody>{xs.filter((_, i) => i % 6 === 0).map((x, r) => <tr key={r}><td className="pr-3">{fmtNum(x)}</td>{series.map(s => <td key={s.name} className="text-right pl-3">{ok(s.pts[r * 6]?.[1]) ? fmtY(s.pts[r * 6][1]) : '–'}</td>)}</tr>)}</tbody></table></div></details>
    </div>
  )
}

// static section sketch: shown without WebGL, under prefers-reduced-motion and while the 3D chunk loads
function Sketch({ el, i, color }) {
  const soft = 'var(--border-strong)', ink = 'var(--text)'
  const c = (v, a, b) => Math.min(b, Math.max(a, v))
  let body = null
  if (el === 'shaft') { const h = c(i.d / i.L * 220, 8, 90), hi_ = c((i.di || 0) / i.d * h, 0, h - 4); body = <><rect x="40" y={100 - h / 2} width="220" height={h} rx="3" fill={color} />{hi_ > 0 && <rect x="40" y={100 - hi_ / 2} width="220" height={hi_} fill="var(--panel2)" />}<path d="M150 20v40" stroke={ink} strokeWidth="2" /><path d="M150 62l-5-9h10z" fill={ink} /></> }
  else if (el === 'spring') { const n = Math.round(c(i.Na + 2, 2, 24)), w = c(i.D / Math.max(i.L0, i.D) * 150, 30, 120); body = <path d={`M${150 - w / 2} 170${Array.from({ length: n }).map((_, k) => `L${150 + w / 2} ${170 - (k + 0.5) * 140 / n}L${150 - w / 2} ${170 - (k + 1) * 140 / n}`).join('')}`} fill="none" stroke={color} strokeWidth={c(i.d / i.D * w, 2, 12)} strokeLinejoin="round" /> }
  else if (el === 'bolt') { const w = c(i.D / i.L * 120, 10, 60); body = <><rect x="70" y="50" width="160" height="50" fill={soft} opacity=".5" /><rect x="70" y="102" width="160" height="50" fill={soft} opacity=".5" /><rect x={150 - w / 2} y="34" width={w} height="134" fill={color} /><rect x={150 - w} y="22" width={2 * w} height="26" fill={color} /><rect x={150 - w} y="154" width={2 * w} height="22" fill={color} /></> }
  else if (el === 'cylinder' || el === 'disk' || el === 'fit') { const ro = 80, ri = el === 'fit' ? c(i.R / i.C * ro, 4, 76) : el === 'disk' && i.shape === 'solid' ? 0 : c(i.a / i.b * ro, 0, 77); body = <><circle cx="150" cy="100" r={ro} fill={color} />{ri > 0 && <circle cx="150" cy="100" r={ri} fill={el === 'fit' ? soft : 'var(--panel2)'} />}</> }
  else if (el === 'column') { const w = c((i.section === 'rect' ? i.h : i.d) / i.L * 600, 4, 60); body = <><rect x="100" y="176" width="100" height="8" fill={soft} /><rect x={150 - w / 2} y="40" width={w} height="136" fill={color} /><path d="M150 6v26" stroke={ink} strokeWidth="2" /><path d="M150 36l-5-9h10z" fill={ink} /></> }
  else if (el === 'rolling') { const ro = 84, ri = c(i.db / i.Do * ro, 8, 70), t = (ro - ri) * 0.2, rm = (ro + ri) / 2, z = Math.round(c(i.Z, 3, 40)), rb = Math.min((ro - ri) * 0.3, Math.PI * rm / z * 0.92)
    body = <><circle cx="150" cy="100" r={ro - t / 2} fill="none" stroke={color} strokeWidth={t} /><circle cx="150" cy="100" r={ri + t / 2} fill="none" stroke={color} strokeWidth={t} />{Array.from({ length: z }).map((_, k) => <circle key={k} cx={150 + rm * Math.cos(2 * Math.PI * k / z)} cy={100 + rm * Math.sin(2 * Math.PI * k / z)} r={rb} fill={soft} />)}</> }
  else if (el === 'journal') { const v = CALC.journal(i), g = 12, r = 62, n = v.n ?? 0, ph = v.phi ?? 0
    body = <><circle cx="150" cy="100" r={r + g + 14} fill={color} /><circle cx="150" cy="100" r={r + g} fill="var(--panel2)" /><circle cx={150 + n * g * Math.sin(ph)} cy={100 + n * g * Math.cos(ph)} r={r} fill={soft} /><path d="M150 4v22" stroke={ink} strokeWidth="2" /><path d="M150 30l-5-9h10z" fill={ink} /></> }
  else if (el === 'gear') { const r1 = c(i.N1 / (i.N1 + i.N2) * 120, 14, 106); body = <><circle cx={30 + r1} cy="100" r={r1} fill={color} stroke={color} strokeWidth="5" strokeDasharray="4 4" /><circle cx={30 + 2 * r1 + (120 - r1)} cy="100" r={120 - r1} fill={soft} stroke={soft} strokeWidth="5" strokeDasharray="4 4" /></> }
  return <svg viewBox="0 0 300 200" className="w-full h-full" role="img" aria-label={`Sketch of the ${ELM[el].label.toLowerCase()} with the current proportions`}>{body}</svg>
}
function webglOK() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))) } catch { return false } }
function View3D({ el, inp, family }) {
  const { theme } = useApp()
  const color = famColor(family || 'steel', theme)
  const [mode, setMode] = useState(() => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'reduced' : webglOK() ? '3d' : 'nogl'))
  const [deb, setDeb] = useState({ el, inp })     // element and inputs are debounced together: the builder must never see one element with another's inputs
  useEffect(() => { const t = setTimeout(() => setDeb({ el, inp }), 140); return () => clearTimeout(t) }, [el, inp])
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] overflow-hidden" style={{ height: 250 }}>
        {mode === '3d' ? <Suspense fallback={<Sketch el={el} i={inp} color={color} />}><Machine3D el={deb.el} inp={deb.inp} color={color} theme={theme} onFail={() => setMode('nogl')} /></Suspense> : <Sketch el={el} i={inp} color={color} />}
      </div>
      <div className="text-[10.5px] text-[var(--dim)] flex items-center gap-1.5 flex-wrap"><Box size={11} />
        {mode === '3d' ? (ELM[el].note3d ? `${ELM[el].note3d} Drag to turn, scroll or pinch to zoom.` : 'Rebuilt from your dimensions, true proportions, scaled to fit. Drag to turn, scroll or pinch to zoom. Grey: mating parts.') : mode === 'reduced' ? 'Static sketch (your system asks for reduced motion).' : 'Static sketch (WebGL is not available).'}{mode !== '3d' && ELM[el].noteSketch ? ` ${ELM[el].noteSketch}` : ''}
        {mode === 'reduced' && webglOK() && <button className="link" onClick={() => setMode('3d')}>show the 3D view</button>}
        {mode === '3d' && <button className="link" onClick={() => setMode('reduced')}>static sketch</button>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
function Field({ spec, value, onChange }) {
  const [k, label, unit, , , o = {}] = spec
  const id = `mi-${k}`
  return (
    <label htmlFor={id} className="flex flex-col gap-0.5 min-w-0 text-[11.5px]" title={o.help}>
      <span className="text-[var(--dim)] leading-tight flex items-center gap-1">{label}{unit ? <span className="text-[var(--faint)]">({unit})</span> : null}{o.help && <Info size={10} className="shrink-0 opacity-70" aria-hidden="true" />}</span>
      {o.sel ? <select id={id} className="sel !py-1 text-[12px] min-w-0 w-full" value={String(value)} onChange={e => { const s = o.sel.find(x => String(x[0]) === e.target.value); onChange(s[0]) }}>{o.sel.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select>
        : <input id={id} className="inp !py-1 mono text-[12px] min-w-0 w-full" type="number" inputMode="decimal" step={o.step ?? 'any'} min={o.min ?? (o.opt ? undefined : 0)} placeholder={o.opt ? 'not set' : undefined} value={value} onChange={e => onChange(e.target.value)} />}
      {o.slide && <input type="range" aria-label={`${label}, slider`} min={o.slide[0]} max={o.slide[1]} step={(o.slide[1] - o.slide[0]) / 400} value={+value || 0} onChange={e => onChange(+(+e.target.value).toPrecision(4))} className="w-full" />}
    </label>
  )
}

export default function MachineElements() {
  const data = useEngmat()
  const { route, navigate, useLazy, brief } = useApp()
  const MD = useLazy('machine')
  // Opened without parameters while a brief holds a part (a tab click, a link from the verify list): the page shows the
  // part of the brief, so that what it then writes back is the same need and not the defaults.
  const q0 = route.params
  const q = !q0.el && brief?.el && ELM[brief.el] ? { el: brief.el, mode: brief.mode, m: brief.m, base: brief.base, ...q0 } : q0
  const el = ELM[q.el] || EL[0]
  const mode = el.modes[q.mode] ? q.mode : Object.keys(el.modes)[0]
  const acted = useRef(false)   // the user changed something on this page
  const set = patch => { acted.current = true; navigate('machine', { el: el.id, mode, m: q.m, base: q.base, ...patch }, true) }
  // choosing a base metal is not a change of the need: a Component designer need stays in the brief
  const setBaseOnly = b => navigate('machine', { el: el.id, mode, m: q.m, base: b }, true)
  // a design brief in the address (b=) carries the inputs that differ from the defaults, so a link back to the part restores the loads
  const [rawAll, setRawAll] = useState(() => { const d = Object.fromEntries(EL.map(e => [e.id, defaults(e)])); if (brief?.el && d[brief.el] && brief.in && typeof brief.in === 'object') d[brief.el] = { ...d[brief.el], ...Object.fromEntries(Object.entries(brief.in).filter(([k]) => k in d[brief.el])) }; return d })
  const raw = rawAll[el.id]
  const setRaw = (k, v) => { acted.current = true; setRawAllFn(k, v) }
  const setRawAllFn = (k, v) => setRawAll(a => ({ ...a, [el.id]: { ...a[el.id], [k]: v } }))
  const [hidden, setHidden] = useState(new Set(['wood', 'element', 'polymer']))
  const [nShow, setNShow] = useState(20)
  const [only, setOnly] = useState('all')
  const [sweepK, setSweepK] = useState(null)
  const [plot, setPlot] = useState('fos')
  const inp = useMemo(() => ({ ...toSI(el, raw), mode }), [el, raw, mode])
  const bad = useMemo(() => el.inputs.filter(i => shown(i, raw, mode) && !i[5]?.sel && !i[5]?.opt && !(inp[i[0]] >= (i[5]?.min ?? 0) && (i[5]?.min === 0 || inp[i[0]] > 0))).map(i => i[1])
    .concat(el.id === 'shaft' && inp.di >= inp.d ? ['bore below the outer diameter'] : [], el.id === 'cylinder' && inp.b <= inp.a ? ['outer radius above the inner radius'] : [], el.id === 'fit' && (inp.C <= inp.R || inp.A >= inp.R) ? ['shaft bore < interface radius < hub radius'] : [],
      el.id === 'disk' && inp.shape !== 'solid' && inp.a >= inp.b ? ['inner radius below the outer radius'] : [], el.id === 'column' && inp.section === 'tube' && inp.di >= inp.d ? ['inner diameter below the outer diameter'] : [], el.id === 'spring' && inp.D <= inp.d ? ['coil diameter above the wire diameter'] : [],
      el.id === 'rolling' && !(inp.X * inp.Fr + inp.Y * inp.Fa > 0) ? ['an equivalent load X F_r + Y F_a above zero'] : [], el.id === 'rolling' && inp.Do <= inp.db ? ['outside diameter above the bore'] : [], el.id === 'rolling' && !(inp.rel > 0 && inp.rel < 1) ? ['reliability'] : []), [el, raw, mode, inp])
  const rows = useMemo(() => (data && MD && !bad.length && !el.noMat ? data.materials.map(m => evaluate(el, inp, m, MD)) : []), [data, MD, el, inp, bad.length])
  if (!data || !MD) return <DesignSkeleton h={520} />
  const vis = rows.filter(r => !hidden.has(r.m.family)).sort((a, b) => ORDER[a.status] - ORDER[b.status] || (el.rank && a.status === 'pass' ? (b.v[el.rank] ?? 0) - (a.v[el.rank] ?? 0) : (a.v.mass ?? 1e99) - (b.v.mass ?? 1e99)))
  const list = only === 'pass' ? vis.filter(r => r.status === 'pass') : vis
  const sel = rows.find(r => r.m.id === q.m) || vis.find(r => r.status === 'pass') || vis[0] || rows[0]
  const fatigueMode = mode !== 'static' && !el.noFat && !el.noMat
  const counts = Object.fromEntries(FAMILIES.map(f => [f.id, rows.filter(r => r.m.family === f.id).length]))
  const byFam = FAMILIES.map(f => { const rs = rows.filter(r => r.m.family === f.id); return { f, n: rs.length, pass: rs.filter(r => r.status === 'pass').length, stat: rs.filter(r => r.status === 'static' || r.status === 'partial').length } }).filter(x => x.n)
  const base = q.base && FAM_OF_BASE[q.base] ? q.base : sel && BASE_OF[sel.m.family] ? BASE_OF[sel.m.family] : 'Ti'
  const groups = [...new Set(el.inputs.filter(i => shown(i, raw, mode)).map(i => i[5]?.g || (i[5]?.fat ? 'Fatigue factors' : 'Target')))]
  // parametric sweep of one input for the selected material
  const sk = el.sweep.includes(sweepK) && shown(el.inputs.find(i => i[0] === sweepK), raw, mode) ? sweepK : el.sweep.find(k => shown(el.inputs.find(i => i[0] === k), raw, mode))
  const sSpec = el.inputs.find(i => i[0] === sk)
  const plotKind = plot === 'life' && !fatigueMode ? 'fos' : (plot === 'dist' && !el.dist) || (plot === 'curve' && !el.curve) ? 'fos' : plot
  let chart = null
  if (sel && !bad.length) {
    const fat = sel.fat.none ? null : sel.fat
    if (plotKind === 'fos' || plotKind === 'life') {
      const x0 = +raw[sk] || sSpec[3], xs = Array.from({ length: 61 }, (_, i) => x0 * Math.pow(10, -0.45 + 0.9 * i / 60))
      const vs = xs.map(x => CALC[el.id]({ ...inp, [sk]: x * sSpec[4] }, sel.mat, fat))
      const keys = plotKind === 'life' ? [['life', 'life']] : el.fos.filter(([k]) => vs.some(v => v[k] != null) && (k !== 'n_fatigue' || fatigueMode)).slice(0, 3)
      chart = { series: keys.map(([k, name]) => ({ name, pts: xs.map((x, i) => [x, plotKind === 'life' ? (vs[i].life === Infinity ? 1e9 : vs[i].life === 0 ? 1e3 : vs[i].life) : vs[i][k] === Infinity || vs[i][k] == null ? null : Math.max(0, vs[i][k])]) })), xLabel: `${sSpec[1]} (${sSpec[2] || '–'})`, yLabel: plotKind === 'life' ? 'Life (cycles)' : 'Factor of safety',
        logY: plotKind === 'life', hline: plotKind === 'life' ? inp.N : inp.FS, vline: x0, fmtY: plotKind === 'life' ? fmtN : fmtF }
    } else if (plotKind === 'dist') {
      const a = el.id === 'disk' ? (inp.shape === 'solid' ? 0 : inp.a) : inp.a, b = inp.b, rs = Array.from({ length: 61 }, (_, i) => a + (b - a) * i / 60)
      const S = r => (el.id === 'cylinder' ? { st: lameT(r, a, b, inp.pi, inp.po || 0), sr: lameR(r, a, b, inp.pi, inp.po || 0) } : inp.shape === 'rim' || !sel.mat.rho ? { st: null, sr: null } : diskStress(Math.max(r, 1e-9), a, b, inp.nu, sel.mat.rho, sel.v.w))
      chart = { series: [{ name: 'hoop', pts: rs.map(r => [r * 1e3, S(r).st == null ? null : S(r).st / MPA]) }, { name: 'radial', pts: rs.map(r => [r * 1e3, S(r).sr == null ? null : S(r).sr / MPA]) }], xLabel: 'Radius (mm)', yLabel: 'Stress (MPa)', fmtY: fmtNum }
    } else if (plotKind === 'curve' && sel.mat.E && sel.mat.sy) {
      const ss = Array.from({ length: 61 }, (_, i) => 5 + i * (Math.max(250, sel.v.slender * 1.3) - 5) / 60)
      chart = { series: [{ name: 'column', pts: ss.map(s => [s, columnStress(s, sel.mat.E, sel.mat.sy) / MPA]) }, { name: 'Euler', pts: ss.map(s => [s, Math.PI ** 2 * sel.mat.E / (s * s) / MPA > sel.mat.sy / MPA * 1.5 ? null : Math.PI ** 2 * sel.mat.E / (s * s) / MPA]) }], xLabel: 'Slenderness L′/ρ', yLabel: 'Failing stress (MPa)', vline: sel.v.slender, mark: [sel.v.slender, sel.v.sig / MPA], fmtY: fmtNum }
    }
  }
  const plots = [['fos', 'Factor of safety'], ...(fatigueMode ? [['life', 'Life']] : []), ...(el.dist ? [['dist', 'Stress through the wall']] : []), ...(el.curve ? [['curve', 'Column curve']] : [])]
  const fatNote = r => (r.fat.none ? r.fat.none : r.fat.kind === 'sn' ? `MIL-HDBK-5J Fig. ${r.fat.curve.fig}` : 'NASA RP-1123 steel rule')
  const flagsOf = r => {
    const out = []
    if (r.fat.kind === 'sn') {
      const x = snReversed(r.fat.curve, inp.N)
      if (x?.conv) out.push(`The curve was not fitted at R = −1: its nearest fitted stress ratio (R = ${x.R}) is used and converted to fully reversed loading with the Goodman line (a derived step).`)
      if (x?.noRange) out.push('The handbook prints the tested stress ratios of this curve only in the plot legend, so R = −1 could not be checked against them. Its caution applies: the model may be unrealistic outside the tested stress ratios.')
      if (x?.capped) out.push('At this life the fitted curve exceeds the tensile strength of the tested lot; it is capped there.')
      if (inp.N > 1e7) out.push('Beyond 10⁷ cycles the fit is usually beyond the tests (run-outs): treat the value as an extrapolation.')
      if (r.fat.map?.note) out.push(`Mapping: ${r.fat.map.note}.`)
    }
    if (r.fat.kind === 'steel' && lo(r.m.props.uts) > 1400) out.push('Tensile strength above 1400 MPa: the rule holds the fatigue limit at 700 MPa.')
    if (r.m.family === 'wood') out.push('Wood: σ is the crushing strength along the grain; the material is anisotropic and this check is indicative at most.')
    if (el.id === 'spring' && r.v.G_est) out.push('No shear modulus in the record: G = E / 2.6 (Poisson ratio 0.3) is used.')
    return out
  }
  const selFlags = sel ? flagsOf(sel) : []
  const warn = []
  if (el.id === 'spring' && sel) { if (sel.v.C < 4 || sel.v.C > 12) warn.push(`Spring index C = ${fmtNum(sel.v.C)}: the source chart covers 2 to 12, and springs below about 4 are hard to coil.`); if (sel.v.clash != null && sel.v.clash < 0) warn.push('The spring goes solid before P_max: the free length is too short for this load.') }
  if (el.id === 'cylinder' && sel?.v.thin >= 10) warn.push('Radius / wall thickness is 10 or more: thin-wall theory would do (AFFDL-TR-69-42 p. 8-68). The Lamé result is still correct.')
  if (el.id === 'bolt' && sel?.v.n_sep != null && sel.v.n_sep < 1) warn.push('The joint separates under this load: the stiffness model no longer holds and the bolt carries the whole external load.')
  if (el.id === 'bolt' && sel?.v.pre_frac > 1) warn.push('The maximum preload alone exceeds the yield load of this bolt material.')
  if (el.id === 'gear' && sel && (sel.v.mc <= 1 || sel.v.mc >= 2)) warn.push(`Contact ratio ${fmtNum(sel.v.mc)}: outside 1 to 2, where the single-tooth formulas and the life model do not apply.`)
  if (el.id === 'gear' && inp.N1 < 17) warn.push('Fewer than 17 teeth: standard 20° full-depth teeth are undercut; the formulas here do not account for it.')
  if (el.id === 'shaft' && inp.d > 0.25) warn.push('Diameter above 250 mm: outside the range of the size-factor expressions (NASA RP-1123).')
  if (el.id === 'shaft' && inp.di / inp.d > 0.8) warn.push('Thin-walled tube: NASA RP-1123 says the applicability of these formulas to thin-wall shafts has not been established.')
  if (fatigueMode && inp.ka === 1) warn.push('Surface factor k_a = 1 is a polished specimen. Lower it for a machined, hot-rolled or forged surface.')
  if (fatigueMode && inp.Kf === 1 && (el.id === 'bolt')) warn.push('K_f = 1 leaves out the stress concentration of the thread: enter a thread fatigue factor from your standard.')

  return (
    <div className="flex flex-col gap-3">
      <div className="card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Cog size={13} className="text-[var(--accent)]" /> Machine elements · size a part, see which materials carry it, then look at how that base metal is alloyed</div>
        <div><div className="text-[11px] text-[var(--dim)] mb-1">1 · Element</div>
          <div className="seg flex-wrap" role="group" aria-label="Machine element">{EL.map(e => <button key={e.id} className={el.id === e.id ? 'on' : ''} aria-pressed={el.id === e.id} onClick={() => set({ el: e.id, mode: undefined, m: undefined })}>{e.label}</button>)}</div>
          <div className="text-[11.5px] text-[var(--dim)] mt-1">{el.what}. Closed-form analysis only: there is no finite-element model here.</div></div>
        <div><div className="text-[11px] text-[var(--dim)] mb-1">2 · {el.modeLabel || 'Load type'}</div>
          <div className="seg flex-wrap" role="group" aria-label={el.modeLabel || 'Load type'}>{Object.entries(el.modes).map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => set({ mode: k })}>{l}</button>)}</div>
          {el.noFat && <div className="text-[11.5px] text-[var(--dim)] mt-1">{el.noFat}</div>}</div>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] gap-4 items-start">
          <div className="flex flex-col gap-3 min-w-0">
            <div className="text-[11px] text-[var(--dim)]">3 · {el.noMat ? 'Loads, dimensions and the values you enter' : 'Dimensions, loads and factors'} (hover a label for guidance)</div>
            {groups.map(g => (
              <fieldset key={g} className="min-w-0"><legend className="text-[11px] font-semibold mb-1">{g}</legend>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-2">
                  {el.inputs.filter(i => shown(i, raw, mode) && (i[5]?.g || (i[5]?.fat ? 'Fatigue factors' : 'Target')) === g).map(i => <Field key={i[0]} spec={i} value={raw[i[0]]} onChange={v => setRaw(i[0], v)} />)}
                </div></fieldset>))}
            {el.tempNote && <div className="text-[11px] text-[var(--dim)] leading-relaxed flex gap-1.5"><Info size={12} className="mt-0.5 shrink-0" /><span><b style={{ color: 'var(--text)' }}>{el.tempNote[0]}</b> {el.tempNote[1]}</span></div>}
            {!el.noMat && <div className="text-[11px] text-[var(--dim)] leading-relaxed flex gap-1.5"><Info size={12} className="mt-0.5 shrink-0" /><span><b style={{ color: 'var(--text)' }}>Temperature.</b> Every strength here is a room-temperature value. Enter a temperature factor for a hot or cold part; the elevated-temperature S/N curves of the handbook are parsed but not used.</span></div>}
          </div>
          <View3D el={el.id} inp={inp} family={sel?.m.family} />
        </div>
        {bad.length > 0 && <div className="text-[12px] text-amber-500 flex gap-1.5" role="alert"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Check the inputs: {bad.join('; ')}.</div>}
      </div>

      {el.noMat && !bad.length && <BearingCards el={el} inp={inp} raw={raw} />}
      {sel && !bad.length && (<>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="card p-3 sm:p-4 flex flex-col gap-2.5 min-w-0">
            <div className="flex items-start gap-2 flex-wrap">
              <div className="min-w-0"><div className="text-[11px] text-[var(--dim)]">4 · Result for the selected material</div>
                <div className="font-semibold text-[14px] leading-tight flex items-center gap-1.5"><FamDot id={sel.m.family} size={14} /><span className="break-words min-w-0">{sel.m.name}</span></div>
                <div className="text-[11px] text-[var(--dim)]">{FAM[sel.m.family].label}{subTag(sel.m) ? ` · ${subTag(sel.m)}` : ''}</div></div>
              <span className="ml-auto"><Verdict s={sel.status} title={sel.why} /></span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {el.fos.filter(([k]) => sel.v[k] != null && (k !== 'n_fatigue' || fatigueMode)).map(([k, l]) => { const req = k === el.sepKey ? inp.SFsep : inp.FS, okk = sel.v[k] >= req; return (
                <div key={k} className="stat !py-2 min-w-0"><div className="v !text-[19px] flex items-center gap-1.5">{fmtF(sel.v[k])}{okk ? <Check size={14} className="text-emerald-500" aria-label="meets the required factor" /> : <X size={14} className="text-red-500" aria-label="below the required factor" />}</div><div className="k">FoS · {l} (need {fmtNum(req)})</div></div>) })}
              {fatigueMode && sel.v.life != null && <div className="stat !py-2 min-w-0"><div className="v !text-[19px]">{fmtN(sel.v.life)}</div><div className="k">life at FoS 1 (cycles)</div></div>}
              <div className="stat !py-2 min-w-0"><div className="v !text-[19px]">{sel.v.mass != null ? fmtNum(sel.v.mass) : '–'}<span className="text-[11px] font-normal text-[var(--dim)]"> kg</span></div><div className="k">mass · volume {fmtNum(sel.v.vol * 1e6)} cm³</div></div>
              <PartCostStat id={sel.m.id} mass={sel.v.mass} />
            </div>
            <CostNote>Material cost: mass × raw-material estimate (element prices only). Steels and copper-beryllium with a nominal composition in the handbook are priced from it; aluminium, magnesium and beryllium records at the price of the base metal alone (additions not priced); carbon and low-alloy steels at a steel product price (unit value of U.S. imports: a trade average, not a mill quote).</CostNote>
            {sel.why && <div className="text-[11.5px] text-[var(--dim)]">{sel.why}.</div>}
            <div className="overflow-x-auto" role="region" aria-label="Computed values" tabIndex={0}>
              <table className="w-full text-[12px]"><tbody>
                {el.outs.filter(([k]) => sel.v[k] != null && typeof sel.v[k] === 'number').map(([k, l, u, s]) => <tr key={k} className="border-t border-[var(--border)]"><td className="py-1 pr-2">{l}</td><td className="py-1 text-right mono whitespace-nowrap">{sel.v[k] === Infinity ? 'none' : fmtNum(sel.v[k] / s)} <span className="text-[var(--dim)]">{u}</span></td></tr>)}
              </tbody></table>
            </div>
            {el.id === 'gear' && sel.v.T10 != null && sel.m.family !== 'steel' && <div className="text-[11.5px] text-[var(--dim)] leading-relaxed" role="note">Surface-pitting life is not shown: the only open life model (NASA RP-1152 eq. 68) is valid for carburized AISI 9310 steel only, and the selected material is not a steel. Enter an allowable contact stress to check the Hertz stress.</div>}
            {el.id === 'gear' && sel.v.T10 != null && sel.m.family === 'steel' && <div className="text-[11.5px] leading-relaxed rounded-lg border border-[var(--border)] p-2.5" role="note"><b>Surface-pitting life, valid for carburized AISI 9310 only.</b> NASA life model (RP-1152 eq. 68, constant fitted to NASA tests of ground, aircraft-quality AISI 9310 gears with good lubrication): 10 % life of one tooth <span className="mono">{fmtNum(sel.v.T10)}</span> million stress cycles{sel.v.T10_hr != null ? <> (<span className="mono">{fmtNum(sel.v.T10_hr)}</span> h)</> : null}; of the pinion <span className="mono">{fmtNum(sel.v.G10)}</span> million revolutions{sel.v.G10_hr != null ? <> (<span className="mono">{fmtNum(sel.v.G10_hr)}</span> h)</> : null}. It is the same number for every steel in the list (it uses the geometry and load only) and must not be read as the life of the steel selected above unless that steel is carburized AISI 9310; it does not apply to through-hardened gears. There is no endurance limit in contact: for other materials only the Hertz stress against an allowable you enter is reported.</div>}
            {fatigueMode && <div className="text-[11.5px] leading-relaxed"><b>Fatigue basis:</b> {sel.fat.kind === 'sn' ? <><BasisBadge basis="typical" title="mean (best-fit) curve of axial tests on small polished specimens: not a design allowable" /> best-fit S/N curve, MIL-HDBK-5J Fig. {sel.fat.curve.fig}, PDF p. {sel.fat.curve.page}: <span className="mono">{sel.fat.curve.eqs.filter(e => e.usable).map(e => e.raw).join(' ; ')}</span> (ksi). Test: {sel.fat.curve.product || 'product form not stated'}, K_t = 1, {sel.fat.curve.loading?.toLowerCase() || 'axial'} loading, tensile strength of the lot {sel.fat.curve.tus_ksi ? `${sel.fat.curve.tus_ksi[0]}${sel.fat.curve.tus_ksi[1] !== sel.fat.curve.tus_ksi[0] ? `–${sel.fat.curve.tus_ksi[1]}` : ''} ksi` : 'not stated'}{sel.fat.curve.eqs.some(e => e.r_lo != null) ? `, fitted for R = ${sel.fat.curve.eqs.filter(e => e.usable && e.r_lo != null).map(e => (e.r_lo === e.r_hi ? e.r_lo : `${e.r_lo} to ${e.r_hi}`)).join(' and ')}` : ''}.</>
              : sel.fat.kind === 'steel' ? <><BasisBadge basis="estimate" title={MD.meta.steel_rule.cite} /> steel rule of thumb, NASA RP-1123 eq. 20: fatigue limit of the polished specimen ≈ 0.5 σ_u, held at 700 MPa above σ_u = 1400 MPa; below 10⁶ cycles a straight S-N line from σ_u + 345 MPa at one cycle.</> : <>{sel.fat.none}.</>}</div>}
            {selFlags.map((f, i) => <div key={i} className="text-[11px] text-amber-500 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /><span>{f}</span></div>)}
            {warn.map((f, i) => <div key={'w' + i} className="text-[11px] text-amber-500 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /><span>{f}</span></div>)}
            <div className="text-[10.5px] text-[var(--dim)] leading-snug flex gap-1.5"><BookOpen size={11} className="mt-0.5 shrink-0" /><span>{el.src}. Sources, pages, derivations and the printed errors that were corrected: docs/MACHINE_ELEMENTS.md.</span></div>
          </div>

          <div className="card p-3 sm:p-4 flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-[11px] text-[var(--dim)] mr-auto">5 · Play with one input ({sel.m.name.length > 28 ? sel.m.name.slice(0, 27) + '…' : sel.m.name})</div>
              <div className="seg text-[12px]" role="group" aria-label="Plot">{plots.map(([k, l]) => <button key={k} className={plotKind === k ? 'on' : ''} aria-pressed={plotKind === k} onClick={() => setPlot(k)}>{l}</button>)}</div>
            </div>
            {(plotKind === 'fos' || plotKind === 'life') && <label className="flex items-center gap-1.5 text-[12px] min-w-0"><span className="text-[var(--dim)] shrink-0">vary</span>
              <select className="sel !py-1 min-w-0" value={sk} onChange={e => setSweepK(e.target.value)}>{el.sweep.filter(k => shown(el.inputs.find(i => i[0] === k), raw, mode)).map(k => <option key={k} value={k}>{el.inputs.find(i => i[0] === k)[1]}</option>)}</select></label>}
            {chart ? <LinePlot {...chart} /> : <div className="text-[12px] text-[var(--dim)] py-10 text-center">Nothing to plot for this material.</div>}
            <div className="text-[11px] text-[var(--dim)] leading-relaxed">{plotKind === 'life' ? 'Life at which the fatigue factor of safety falls to 1, between 10³ and 10⁹ cycles (the ends of the scale mean “below” and “above”). The dashed line is the design life.' : plotKind === 'fos' ? 'All other inputs stay as entered; the dotted line is the current value, the dashed line the required factor.' : plotKind === 'dist' ? 'Stress across the wall for the current inputs.' : 'Johnson parabola below the transition slenderness, Euler hyperbola above it; the dot is the applied stress.'}</div>
          </div>
        </div>

        <div className="card p-3 sm:p-4 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-end gap-2">
            <div className="mr-auto min-w-0"><div className="text-[11px] text-[var(--dim)]">6 · What the material must supply, and which materials do</div>
              <div className="flex flex-wrap gap-2 mt-1">
                {sel.v.req_sy != null && <span className="pill mono">σ_y ≥ {fmtNum(sel.v.req_sy / MPA)} MPa</span>}
                {fatigueMode && sel.v.req_S != null && <span className="pill mono" title="fully reversed strength of the polished specimen at the design life, before the mean-stress correction that depends on each material">fatigue strength at N ≥ {fmtNum(sel.v.req_S / MPA)} MPa</span>}
                {el.id === 'column' && sel.v.req_E != null && <span className="pill mono">E ≥ {fmtNum(sel.v.req_E / GPA)} GPa (Euler)</span>}
                {el.id === 'disk' && <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('ashby', { x: 'rho', y: 'sy' })}>energy per mass = K_s σ_y/ρ: see σ against ρ on the Materials chart <ArrowRight size={11} /></button>}
              </div></div>
            <div className="seg text-[12px]" role="group" aria-label="Show"><button className={only === 'all' ? 'on' : ''} aria-pressed={only === 'all'} onClick={() => setOnly('all')}>all</button><button className={only === 'pass' ? 'on' : ''} aria-pressed={only === 'pass'} onClick={() => setOnly('pass')}>passing only</button></div>
          </div>
          <FamilyLegend data={data} hidden={hidden} setHidden={setHidden} counts={counts} />
          <div className="text-[12px]" aria-live="polite"><b>{vis.filter(r => r.status === 'pass').length}</b> of {vis.length} shown materials pass with FoS ≥ {fmtNum(inp.FS)}{fatigueMode ? <>; <b>{vis.filter(r => r.status === 'static').length}</b> pass the static check but have no fatigue assessment</> : null}; {vis.filter(r => r.status === 'na').length} are not assessable. Sorted: passing first, then by {el.rank ? 'energy per mass' : 'mass'}.</div>
          <div className="overflow-x-auto" role="region" aria-label="Materials for this element, with factors of safety" tabIndex={0}>
            <div className="sm:hidden text-[10.5px] text-[var(--dim)] mb-1">Wide table: swipe sideways to see every column.</div>
            <table className="w-full text-[12px]">
              <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">material</th><th className="text-left font-normal">verdict</th><th className="text-right font-normal">FoS static</th>{fatigueMode && <th className="text-right font-normal pl-2">FoS fatigue</th>}{el.rank && <th className="text-right font-normal pl-2">K_s σ_y/ρ (kJ/kg)</th>}<th className="text-right font-normal pl-2">mass (kg)</th></tr></thead>
              <tbody>{list.slice(0, nShow).map(r => { const sb = r.m.props[el.id === 'column' && !r.mat.sy ? 'E' : 'sy']?.basis; return (
                <tr key={r.m.id} className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--panel2)]" style={r.m.id === sel.m.id ? { background: 'color-mix(in srgb, var(--accent) 10%, transparent)' } : undefined} onClick={() => set({ m: r.m.id })}>
                  <td className="py-1 pr-2 min-w-[150px]"><button className="text-left hover:text-[var(--accent)] inline-flex items-start gap-1.5" aria-pressed={r.m.id === sel.m.id} onClick={e => { e.stopPropagation(); set({ m: r.m.id }) }}><span className="mt-[3px]"><FamDot id={r.m.family} /></span><span>{r.m.name}{subTag(r.m) && <span className="block text-[10.5px] text-[var(--dim)]">{subTag(r.m)}</span>}</span></button></td>
                  <td className="pr-2 whitespace-nowrap"><Verdict s={r.status} title={r.why} /></td>
                  <td className="text-right mono whitespace-nowrap">{fmtF(r.nS ?? r.v.n_euler)} {sb && <BasisBadge basis={sb} title={data.meta.basis[sb]} />}</td>
                  {fatigueMode && <td className="text-right mono whitespace-nowrap pl-2" title={fatNote(r)}>{r.nF != null ? <>{fmtF(r.nF)} <BasisBadge basis={r.fat.kind === 'sn' ? 'typical' : 'estimate'} title={fatNote(r)} /></> : <span className="text-[var(--dim)] font-sans text-[11px]">not assessed for fatigue</span>}</td>}
                  {el.rank && <td className="text-right mono whitespace-nowrap pl-2">{r.v[el.rank] != null ? fmtNum(r.v[el.rank] / 1e3) : '–'}</td>}
                  <td className="text-right mono whitespace-nowrap pl-2">{r.v.mass != null ? fmtNum(r.v.mass) : '–'}</td>
                </tr>) })}</tbody>
            </table>
          </div>
          {list.length > nShow && <button className="pill self-start hover:border-[var(--border-strong)]" onClick={() => setNShow(n => n + 40)}>show more ({list.length - nShow} left)</button>}
          <div className="text-[11px] text-[var(--dim)] leading-relaxed flex flex-col gap-1">
            <div><b style={{ color: 'var(--text)' }}>How to read the badges.</b> Static factors use the low end of each strength range and carry the basis of that strength (<BasisBadge basis="minimum" /> handbook design minimum, <BasisBadge basis="measured" /> one published measurement, <BasisBadge basis="typical" />). Fatigue factors carry <BasisBadge basis="typical" /> where a MIL-HDBK-5J best-fit S/N curve is mapped to the record ({MD.meta.n_mapped_records} records, {MD.meta.n_mapped_curves} curves: a mean curve, not an allowable) and <BasisBadge basis="estimate" /> where the NASA RP-1123 rule for steels is used. No rule is applied to aluminium, titanium, nickel, copper or magnesium alloys without a mapped curve: they show “not assessed for fatigue”.</div>
            <div><b style={{ color: 'var(--text)' }}>Not assessed.</b> Ceramics, glasses, polymers and woods are never assessed for fatigue. A ceramic or glass has no yield strength; its flexural and compressive strength are not put in its place, so every check that needs σ_y lists it as not assessable.</div>
          </div>
        </div>

        <div className="card p-3 sm:p-4 flex flex-col gap-2">
          <div className="text-[11px] text-[var(--dim)]">7 · Families that pass, and the base metal to alloy</div>
          <div className="overflow-x-auto" role="region" aria-label="Pass counts by family" tabIndex={0}>
            <table className="w-full text-[12px]"><thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">family</th><th className="text-right font-normal">pass</th>{fatigueMode && <th className="text-right font-normal pl-2">static only</th>}<th className="text-right font-normal pl-2">records</th><th className="text-left font-normal pl-3">base metal</th></tr></thead>
              <tbody>{byFam.map(({ f, n, pass, stat }) => <tr key={f.id} className="border-t border-[var(--border)]" data-fam={f.id} data-pass={pass} data-n={n}><td className="py-1 pr-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><FamDot id={f.id} />{f.label}</span></td><td className="text-right mono">{pass}</td>{fatigueMode && <td className="text-right mono pl-2">{stat}</td>}<td className="text-right mono pl-2">{n}</td>
                <td className="pl-3">{BASE_OF[f.id] ? <button className="pill hover:border-[var(--border-strong)]" aria-pressed={base === BASE_OF[f.id]} style={base === BASE_OF[f.id] ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined} onClick={() => { setBaseOnly(BASE_OF[f.id]); document.getElementById('alloy-base')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>alloy {BASE_OF[f.id]} <ArrowRight size={11} /></button> : <span className="text-[var(--dim)] text-[11px]">–</span>}</td></tr>)}</tbody></table>
          </div>
        </div>

        <AlloyBase base={base} setBase={setBaseOnly} sel={sel} data={data} MD={MD} own={() => !(brief?.cd && !brief?.el) || acted.current} mkBrief={extra => {
          const d0 = defaults(el)
          const req = [sel.v.req_sy != null ? `σ_y ≥ ${fmtNum(sel.v.req_sy / MPA)} MPa` : null, fatigueMode && sel.v.req_S != null ? `fatigue strength ≥ ${fmtNum(sel.v.req_S / MPA)} MPa` : null, el.id === 'column' && sel.v.req_E != null ? `E ≥ ${fmtNum(sel.v.req_E / GPA)} GPa` : null].filter(Boolean)
          const load = el.inputs.filter(i => i[5]?.g === 'Loads' && shown(i, raw, mode) && raw[i[0]] !== '' && Number(raw[i[0]]) !== 0).slice(0, 4).map(i => `${i[0]} = ${raw[i[0]]}${i[2] ? ` ${i[2]}` : ''}`)
          return { v: 1, el: el.id, part: el.label, mode, ml: el.modes[mode], load, req, fs: inp.FS, m: sel.m.id, mn: BASE_OF[sel.m.family] === base ? sel.m.name : undefined, in: Object.fromEntries(Object.entries(raw).filter(([k, x]) => x !== d0[k])), cd: undefined, ...extra }
        }} />
        <details className="card p-3 sm:p-4"><summary className="cursor-pointer text-[12px] font-semibold">Every property of {sel.m.name}, with basis and source</summary><div className="mt-2"><MaterialCard m={sel.m} data={data} /></div></details>
      </>)}
      <Disclaimer />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Result, plot and material note of an element that takes no material from the materials layer (rolling bearing, journal bearing).
const fmtQ = x => (x == null || !isFinite(x) ? '–' : Math.abs(x) >= 1e7 ? `${(x / Math.pow(10, Math.floor(Math.log10(Math.abs(x))))).toFixed(2)} × 10^${Math.floor(Math.log10(Math.abs(x)))}` : Math.abs(x) < 1 && x !== 0 ? `${+x.toPrecision(3)}` : fmtNum(x))
function BearingCards({ el, inp, raw }) {
  const [plotId, setPlotId] = useState(null)
  const [sweepK, setSweepK] = useState(null)
  const v = CALC[el.id](inp)
  const R = el.id === 'rolling', pct = x => `${+(x * 100).toPrecision(3)} %`
  // checks: [label, value, required, passes]
  const checks = R ? [...(v.Lsys_h != null && inp.Lreq > 0 ? [[`life at ${pct(inp.rel)} reliability`, `${fmtQ(v.Lsys_h)} h`, `${fmtQ(inp.Lreq)} h`, v.Lsys_h >= inp.Lreq]] : []), ...(v.s0 != null ? [['static safety C_0 / P_0', fmtQ(v.s0), fmtQ(inp.s0req || 1), v.s0 >= (inp.s0req || 1)]] : [])]
    : [...(v.n_film != null ? [['minimum film thickness', `${fmtQ(v.hmin * 1e6)} µm`, `${fmtQ(inp.hreq * 1e6)} µm`, v.n_film >= 1]] : []), ...(v.n_p != null ? [['unit load p', `${fmtQ(v.p / MPA)} MPa`, `at most ${fmtQ(inp.pAllow / MPA)} MPa`, v.n_p >= 1]] : []), ...(v.n_pv != null ? [['p · V', `${fmtQ(v.pV / MPA)} MPa·m/s`, `at most ${fmtQ(inp.pvAllow / MPA)} MPa·m/s`, v.n_pv >= 1]] : [])]
  const status = !checks.length ? null : checks.every(c => c[3]) ? 'pass' : 'fail'
  const warn = []
  if (R) {
    if (String(raw.C) === String(el.inputs.find(i => i[0] === 'C')[3])) warn.push('C is still the placeholder this page starts with, not the rating of a real bearing: enter the basic dynamic load rating from the catalogue of your bearing.')
    if (inp.Fa > 0 && inp.Y === 0) warn.push('There is an axial load but Y = 0, so it does not enter the equivalent load. Enter X and Y for your bearing and load ratio.')
    if (inp.rel > 0.9) warn.push('Above 90 % reliability the two-parameter Weibull line is an extrapolation into the early failures, where measured lives are longer than it predicts (in a set of 2500 bearings the fit was good between 10 and 60 % failed; NASA/TP-2013-215305, p. 6). The value shown is therefore on the low side, and it is not the a_1 table of ISO 281, which is not an open source.')
    if (v.CP < 1) warn.push('The equivalent load exceeds the dynamic rating: far outside the range of the life equation.')
    if (inp.mode === 'roller') warn.push('Roller bearings: the exponent 10/3 of the standards is used. NASA/TP-2013-215305 argues that it under-predicts the life of modern roller bearings (field data fitted p = 5.2).')
    if (v.s0 == null) warn.push('No static rating C_0 entered: the static check is not made.')
    else if (!(inp.P0 > 0) && inp.Fa > 0) warn.push('The static check uses the dynamic equivalent load P. With an axial load the static factors of the catalogue differ from X and Y: enter P_0.')
  } else {
    if (v.ld > 1) warn.push(`Length / diameter = ${fmtQ(v.ld)}: the short-bearing solution “applies best to bearings having a length-diameter ratio up to 1” (NACA Report 1157). Above that it overstates the eccentricity less and less reliably; treat the result as indicative.`)
    if (v.n > 0.9) warn.push(`Eccentricity ratio ${fmtQ(v.n)}: the film is very thin (${fmtQ(v.hmin * 1e6)} µm). Roughness, misalignment and shaft deflection, none of which is in this model, decide whether the surfaces touch.`)
    if (v.n < 0.1) warn.push('Eccentricity ratio below 0.1: a lightly loaded journal runs almost centred. Oil whirl (instability) is not assessed here.')
    if (!checks.length) warn.push('No limit entered, so there is no verdict: the numbers are computed, not judged. Enter the film thickness, unit load or p·V you accept.')
  }
  const plot = el.plots.find(p => p.id === plotId) || el.plots[0]
  const sk = el.sweep.includes(sweepK) ? sweepK : el.sweep[0], sSpec = el.inputs.find(i => i[0] === sk)
  const x0 = +raw[sk] > 0 ? +raw[sk] : sSpec[3] || 1, xs = Array.from({ length: 61 }, (_, i) => x0 * Math.pow(10, -0.45 + 0.9 * i / 60))
  const vs = xs.map(x => CALC[el.id]({ ...inp, [sk]: x * sSpec[4] }))
  let ys = plot.ys.filter(([k]) => vs.some(q => q[k] != null && isFinite(q[k])))
  if (R && plot.id === 'life' && inp.rel === 0.9 && (inp.a23 ?? 1) === 1 && (inp.nb ?? 1) === 1) ys = ys.slice(0, 1)     // the second line would lie on the first
  const hl = plot.hline && inp[plot.hline] > 0 ? inp[plot.hline] / (plot.hscale || 1) : null
  const chart = { series: ys.map(([k, name]) => ({ name, pts: xs.map((x, i) => [x, vs[i][k] == null || !isFinite(vs[i][k]) ? null : vs[i][k] / (plot.scale || 1)]) })), xLabel: `${sSpec[1]} (${sSpec[2] || '–'})`, yLabel: plot.yLabel, logY: !!plot.logY, hline: hl, vline: x0, fmtY: fmtQ }
  return (<>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div className="card p-3 sm:p-4 flex flex-col gap-2.5 min-w-0">
        <div className="flex items-start gap-2 flex-wrap">
          <div className="min-w-0"><div className="text-[11px] text-[var(--dim)]">4 · Result</div>
            <div className="font-semibold text-[14px] leading-tight">{el.label}{R ? `, ${inp.mode === 'roller' ? 'roller' : 'ball'}` : ', short-bearing solution'}</div>
            <div className="text-[11px] text-[var(--dim)]">{R ? 'from the ratings you entered; no material data are used' : 'full oil film; no material data are used'}</div></div>
          {status && <span className="ml-auto"><Verdict s={status} title={status === 'pass' ? 'every limit you entered is met' : 'at least one limit you entered is not met'} /></span>}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {el.tiles.filter(([k]) => v[k] != null && isFinite(v[k])).map(([k, l, u, s]) => <div key={k} className="stat !py-2 min-w-0"><div className="v !text-[19px] break-words">{fmtQ(v[k] / s)}{u && <span className="text-[11px] font-normal text-[var(--dim)]"> {u}</span>}</div><div className="k">{l}</div></div>)}
        </div>
        {checks.length > 0 && <div className="flex flex-col gap-1 text-[12px]" role="list" aria-label="Checks against the limits you entered">{checks.map(([l, val, req, ok]) => <div key={l} role="listitem" className="flex items-start gap-1.5">{ok ? <Check size={14} className="text-emerald-500 mt-0.5 shrink-0" aria-label="met" /> : <X size={14} className="text-red-500 mt-0.5 shrink-0" aria-label="not met" />}<span>{l}: <span className="mono">{val}</span> <span className="text-[var(--dim)]">(need {req})</span></span></div>)}</div>}
        <div className="overflow-x-auto" role="region" aria-label="Computed values" tabIndex={0}>
          <table className="w-full text-[12px]"><tbody>
            {el.outs.filter(([k]) => v[k] != null && typeof v[k] === 'number' && isFinite(v[k]) && (k !== 'Lsys_h' || inp.nb > 1)).map(([k, l, u, s], i) => <tr key={k + i} className="border-t border-[var(--border)]"><td className="py-1 pr-2">{l}</td><td className="py-1 text-right mono whitespace-nowrap">{fmtQ(v[k] / s)} <span className="text-[var(--dim)]">{u}</span></td></tr>)}
          </tbody></table>
        </div>
        {!R && <div className="text-[11.5px] leading-relaxed rounded-lg border border-[var(--border)] p-2.5" role="note"><b>Petroff check.</b> A centred journal with no load would have the friction coefficient <span className="mono">{fmtQ(v.f0)}</span> and lose <span className="mono">{fmtQ(v.power0)}</span> W (Petroff). Under load the short-bearing solution multiplies this by 1/√(1 − n²) = <span className="mono">{fmtQ(v.fr)}</span>. Without end leakage (Sommerfeld, an infinitely long bearing) the same Sommerfeld number would give n = <span className="mono">{fmtQ(v.n_long)}</span> instead of <span className="mono">{fmtQ(v.n)}</span>: end leakage is why a bearing of ordinary length runs so much more eccentric.</div>}
        {R && <div className="text-[11.5px] leading-relaxed rounded-lg border border-[var(--border)] p-2.5" role="note"><b>What the life means.</b> L10 is the life that 90 % of a large group of identical bearings reaches before the first sign of rolling-contact fatigue; 10 % fail earlier and the median bearing lasts about {fmtQ(weibullFactor(0.5, v.e))} times longer. It says nothing about wear, lubricant failure, contamination, corrosion or cage failure, which end many bearings first.</div>}
        {warn.map((f, i) => <div key={i} className="text-[11px] text-amber-500 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /><span>{f}</span></div>)}
        <div className="text-[10.5px] text-[var(--dim)] leading-snug flex gap-1.5"><BookOpen size={11} className="mt-0.5 shrink-0" /><span>{el.src}. Sources, pages, quotations and what is derived: docs/MACHINE_ELEMENTS.md.</span></div>
      </div>
      <div className="card p-3 sm:p-4 flex flex-col gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-[11px] text-[var(--dim)] mr-auto">5 · Play with one input</div>
          <div className="seg text-[12px] flex-wrap" role="group" aria-label="Plot">{el.plots.map(p => <button key={p.id} className={plot.id === p.id ? 'on' : ''} aria-pressed={plot.id === p.id} onClick={() => setPlotId(p.id)}>{p.label}</button>)}</div>
        </div>
        <label className="flex items-center gap-1.5 text-[12px] min-w-0"><span className="text-[var(--dim)] shrink-0">vary</span>
          <select className="sel !py-1 min-w-0" value={sk} onChange={e => setSweepK(e.target.value)}>{el.sweep.map(k => <option key={k} value={k}>{el.inputs.find(i => i[0] === k)[1]}</option>)}</select></label>
        {chart.series.length ? <LinePlot {...chart} /> : <div className="text-[12px] text-[var(--dim)] py-10 text-center">Nothing to plot: this quantity needs an input that is not set.</div>}
        <div className="text-[11px] text-[var(--dim)] leading-relaxed">{plot.note}</div>
      </div>
    </div>
    <div className="card p-3 sm:p-4 flex flex-col gap-1.5 text-[12px] leading-relaxed" role="note">
      <div className="text-[11px] text-[var(--dim)]">6 · Materials</div>
      <div><b>{el.matNote[0]}</b> {el.matNote[1]}</div>
    </div>
  </>)
}

// ---------------------------------------------------------------------------------------------------------------------
// "Alloy this base": the elements real alloys of the base contain (each from a pinned open source), the phase behaviour of every
// base-element binary in the COMPASS data (CALPHAD label first, out-of-fold prediction separately), and links into the alloy pages.
const NOTES = {
  partial: ['Precipitation (age) hardening (solution treat, quench, age) needs a solid solubility that falls with temperature. The class label does not show whether it does: the “diagram” column reads the solvus from the assessed diagram, as the Solute finder does, and no verdict is given.', 'NIST SP 958 (2001), pp. 14–15; MIL-HDBK-5J pp. 3-45, 3-312, 6-3'],
  isomorphous: ['Solid-solution strengthening only (plus cold work and grain refinement): one phase at every composition, so this pair alone gives no precipitation route. The effect grows with the atomic-size difference.', 'Marenych and Kostryzhev, Metals 10 (2020) 1358, CC BY 4.0; MIL-HDBK-5J p. 5-51'],
  intermetallic: ['Two faces. As a fine, coherent dispersion in a ductile matrix, intermetallic precipitates are the most effective strengtheners; as a bulk or continuous phase they are brittle at room temperature and embrittle the alloy.', 'Wang et al., Entropy 20 (2018) 878, CC BY 4.0; NASA TM-103796 (1991); MIL-HDBK-5J section 1.4.10'],
}
const SHORT = { isomorphous: 'solid-solution strengthening only', intermetallic: 'intermetallic: strengthens as a fine dispersion, embrittles in bulk' }
const ClassChip = ({ c, faint }) => <span className="badge" style={{ background: `color-mix(in srgb, ${CLASS_COLOR[c]} ${faint ? 12 : 24}%, transparent)`, border: `1px ${faint ? 'dashed' : 'solid'} color-mix(in srgb, ${CLASS_COLOR[c]} 70%, transparent)`, color: 'var(--text)' }}>{CLASS_LABEL[c] || c}</span>

function AlloyBase({ base, setBase, sel, data, MD, mkBrief, own }) {
  const { pairIndex, navigate, useLazy, brief, setBrief } = useApp()
  const TI = useLazy('ternindex'), WIN = useLazy('windows')
  // what the assessed diagram shows for a solute in this base at T_ref: the same reading as the Solute finder (windows.json)
  const reading = (p, e) => {
    const r = WIN?.sys?.[p.pair]?.[p.A === base ? 'A' : 'B']?.ref
    if (!WIN) return null
    if (!r) return `no solid ${base}-rich phase at T_ref`
    if (r.kind === 'c') return `${r.ph}: continuous solid solution at T_ref`
    const al = alloFlag(WIN, base, e)
    return `${r.ph}: ${r.s == null ? '' : `${pct(r.s)} at.% at T_ref, `}${KIND[r.kind]?.label}${r.partner && !'lg'.includes(r.kind) ? ` against ${r.partner}${PTYPE[r.ptype] ? ` (${PTYPE[r.ptype]})` : ''}` : ''}${r.cmax ? `; solvus max ${pct(r.cmax[0])} at.% at ${r.cmax[1].toFixed(0)} K` : ''}${r.drop != null ? `, drop ${pct(r.drop)} at.%` : ''}${al ? `; caveat: ${al.partner} is an allotrope of ${e} itself, so this is not a precipitation solvus` : ''}`
  }
  const A = MD.alloying[base]
  const els = Object.keys(A.elements)
  const matEls = (sel.m.principal || []).filter(e => e !== base && els.includes(e))
  const [pick, setPick] = useState([])
  const [pickFor, setPickFor] = useState(null)   // the base the ticks were chosen for: after a change of base the old ticks are not written to the brief
  const first = useRef(true)   // on arrival with a brief for this base, its ticked elements are restored once
  const [inited, setInited] = useState(false)
  const touched = useRef(false)   // the user changed the base or the ticks on this page
  useEffect(() => { const fromBrief = first.current && brief?.base === base && Array.isArray(brief.sol) && brief.sol.length ? brief.sol.filter(e => els.includes(e)).slice(0, 5) : null; first.current = false; setPick(fromBrief?.length ? fromBrief : BASE_OF[sel.m.family] === base && matEls.length ? matEls.slice(0, 3) : els.filter(e => pairIndex[`${base}-${e}`]).slice(0, 2)); setPickFor(base); setInited(true) }, [base, sel.m.id])   // eslint-disable-line
  // The design brief that travels with the links below. This page owns the need (part, loads, requirement, material) and
  // merges it into the active brief; every other field (service conditions, windows, a base or solutes chosen in the design
  // thread that this page does not list) is kept. Base and solutes are rewritten only once they are changed here.
  const briefNow = () => {
    // a need written by the Component designer is not replaced by this page's part until something is changed here
    const cur = brief || {}, need = own() ? mkBrief({}) : {}
    if (!own() && !touched.current) return cur
    if (pickFor !== base) return cur   // the ticks still belong to the previous base: wait for the defaults of this one
    if (cur.base && cur.base !== base && !touched.current) return { ...cur, ...need }
    const extras = cur.base === base && Array.isArray(cur.sol) ? cur.sol.filter(e => !els.includes(e)) : []
    const sol = [...pick.filter(e => pairIndex[`${base}-${e}`]), ...extras]
    return { ...cur, ...need, base, sol, win: cur.win && cur.base === base ? Object.fromEntries(Object.entries(cur.win).filter(([k]) => sol.includes(k))) : undefined }
  }
  const briefKey = JSON.stringify(briefNow())
  useEffect(() => { if (brief && inited) setBrief(JSON.parse(briefKey)) }, [briefKey, !!brief, inited])   // eslint-disable-line
  const go = (tab, extra) => navigate(tab, extra, false, JSON.parse(briefKey))
  const toggle = e => { touched.current = true; setPick(p => (p.includes(e) ? p.filter(x => x !== e) : p.length < 5 ? [...p, e] : p)) }
  const inPairs = pick.filter(e => pairIndex[`${base}-${e}`])
  const formula = inPairs.length ? `${base}${Math.round(100 - 5 * inPairs.length)}${inPairs.map(e => `${e}5`).join('')}` : null
  const tern = inPairs.length === 2 ? [base, ...inPairs].sort().join('-') : null
  const hasTern = tern && TI?.sys?.[tern]?.ok
  // measured titanium alloys nearest to a target composition (wt.%): the selected record's own composition, else 5 wt.% of each chosen element
  const target = base === 'Ti' ? (sel.m.comp && sel.m.family === 'ti' ? Object.fromEntries(Object.entries(sel.m.comp).map(([e, w]) => [e, w * 100])) : pick.length ? { Ti: 100 - 5 * pick.length, ...Object.fromEntries(pick.map(e => [e, 5])) } : null) : null
  const near = useMemo(() => {
    if (!target) return []
    return data.materials.filter(m => m.kind === 'literature' && m.comp && m.id !== sel.m.id).map(m => { const ks = new Set([...Object.keys(target), ...Object.keys(m.comp)]); let d = 0; ks.forEach(k => { if (k !== 'Ti') d += Math.abs((target[k] || 0) - (m.comp[k] || 0) * 100) }); return { m, d } }).sort((a, b) => a.d - b.d).slice(0, 6)
  }, [base, sel.m.id, pick.join(',')])   // eslint-disable-line
  return (
    <div id="alloy-base" className="card p-3 sm:p-4 flex flex-col gap-3" style={{ scrollMarginTop: 80 }}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)] mr-auto"><FlaskConical size={13} className="text-[var(--accent)]" /> 8 · Alloy this base</div>
        <div className="seg text-[12px]" role="group" aria-label="Base metal">{Object.keys(MD.alloying).map(b => <button key={b} className={base === b ? 'on' : ''} aria-pressed={base === b} onClick={() => { touched.current = true; setBase(b) }}>{b}</button>)}</div>
      </div>
      <div className="text-[12px] leading-relaxed rounded-lg px-3 py-2" style={{ borderLeft: '3px solid var(--accent)', background: 'var(--panel2)' }} role="note">
        <b>COMPASS predicts phase behaviour, not the strength of a new alloy.</b> What follows is the binary equilibrium class of {base} with each alloying element: it tells you which strengthening routes are thermodynamically available. How strong an alloy becomes depends on composition, processing, heat treatment and microstructure, none of which these data contain. Commercial alloys are not sums of binaries either: ternary compounds do not appear in any binary.
      </div>
      {base === 'Fe' && <div className="text-[12px] leading-relaxed text-amber-500 flex gap-1.5" role="note"><AlertTriangle size={13} className="mt-0.5 shrink-0" /><span><b>Steels: no pair-class link.</b> The strength of a steel comes from carbon (and nitrogen), and the binary data hold no C, N, O, B, H, P or S: Fe–C is not among the 970 systems. The rows below are only the substitutional elements the handbook names; their Fe–X classes say nothing about hardenability, carbides or tempering, so do not read them as a guide to steel strength.</span></div>}
      {base === 'Ni' && <div className="text-[11.5px] text-[var(--dim)]">The “Ni / Co alloys” family of the materials list also holds iron-base (A-286, N-155) and cobalt-base (L-605, HS 188, MP35N) heat-resistant alloys; the element list is the handbook’s for nickel-base alloys.</div>}
      {els.length === 0 ? <div className="text-[12px] text-[var(--dim)]">No pinned open source lists alloying elements for {base}: none available.</div> : (
        <div className="overflow-x-auto" role="region" aria-label={`Alloying elements of ${base} with the phase behaviour of each binary`} tabIndex={0}>
          <div className="sm:hidden text-[10.5px] text-[var(--dim)] mb-1">Wide table: swipe sideways to see every column.</div>
          <table className="w-full text-[12px]">
            <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">use</th><th className="text-left font-normal">element</th><th className="text-left font-normal pl-2"><Ev k="assessed" /> CALPHAD label</th><th className="text-left font-normal pl-2">out-of-fold conformal set</th><th className="text-left font-normal pl-2 min-w-[210px]"><Ev k="assessed" /> diagram at T_ref (as in the Solute finder)</th><th className="text-left font-normal pl-2 min-w-[200px]">why this element is listed</th></tr></thead>
            <tbody>{els.map(e => {
              const p = pairIndex[`${base}-${e}`], ev = A.elements[e], c = A.comp?.[e]
              const differ = p && [...p.truth].sort().join() !== [...p.pred].sort().join()
              return (
                <tr key={e} className="border-t border-[var(--border)] align-top">
                  <td className="py-1.5"><input type="checkbox" aria-label={`Use ${e}`} disabled={!p} checked={pick.includes(e)} onChange={() => toggle(e)} /></td>
                  <td className="py-1.5 font-semibold whitespace-nowrap">{p ? <button className="link" onClick={() => go('pair', p.pair)} title="Open the system page, carrying this part as a design brief">{base}–{e}</button> : `${base}–${e}`}</td>
                  <td className="py-1.5 pl-2">{p ? <span className="inline-flex flex-wrap gap-1 items-center">{p.truth.map(c2 => <ClassChip key={c2} c={c2} />)}<span className="text-[10.5px] text-[var(--dim)]">{p.tdb}{p.year ? `, ${p.year}` : ''}</span></span> : <span className="text-[var(--dim)]">not in the binary data</span>}</td>
                  <td className="py-1.5 pl-2">{p ? <span className="inline-flex flex-wrap gap-1 items-center"><PredSet set={p.conformal} oof compact />{differ && <span className="badge" style={{ border: '1px solid #f59e0b', color: 'var(--text)' }} title="The model prediction, made without this system in training, differs from the CALPHAD label"><AlertTriangle size={10} className="text-amber-500" />differs</span>}</span> : <span className="text-[var(--dim)]">–</span>}</td>
                  <td className="py-1.5 pl-2 text-[11px] leading-snug" data-reading={e}>{p ? <><div>{reading(p, e) ?? <span className="skeleton inline-block h-3 w-32" />}</div>{p.truth.filter(c2 => SHORT[c2]).map(c2 => <div key={c2} className="text-[var(--dim)]">{SHORT[c2]}</div>)}</> : <span className="text-[var(--dim)]">–</span>}</td>
                  <td className="py-1.5 pl-2 text-[10.5px] text-[var(--dim)] leading-snug">{ev.filter(k => k !== 'comp').slice(0, 2).map(k => <div key={k}>“{A.evidence[k].quote}” (MIL-HDBK-5J, PDF p. {A.evidence[k].page}: {A.evidence[k].covers})</div>)}{c && <div>In {c.n_lit} of 286 published Ti alloys (Salvador et al., Zenodo, CC BY 4.0){c.n_mil ? ` and ${c.n_mil} handbook tables` : ''}, {c.w_lo}–{c.w_hi} wt.%.</div>}</td>
                </tr>) })}</tbody>
          </table>
        </div>)}
      <div className="text-[11px] leading-relaxed flex flex-col gap-1" role="note"><div className="font-semibold">What each class offers (qualitative, by CALPHAD label; not a verdict on any alloy)</div>
        {Object.entries(NOTES).map(([c, [t, cite]]) => <div key={c}><ClassChip c={c} /> {t} <span className="text-[var(--dim)]">[{cite}]</span></div>)}
        <div className="text-[var(--dim)]">Immiscible: no note is given, because no open source was read for a general statement about that class.</div></div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">The CALPHAD label is computed from a published thermodynamic assessment and is the reference. The prediction is the model’s out-of-fold output (made with this system held out of training); it is not a measurement and sometimes disagrees with the label, as for Ti–Mo, Fe–Mo and Mg–Zn. Elements outside the 970 binaries (carbon, nitrogen, oxygen, boron, lead and unassessed systems) are shown without a class, never guessed.</div>
      <div className="flex flex-col gap-1.5">
        <div className="text-[11.5px]"><b>Carry on in the alloy pages</b> with {base}{inPairs.length ? ` + ${inPairs.join(', ')}` : ''} (tick up to five elements above):</div>
        <div className="flex flex-wrap gap-1.5">
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('design', { s: base, v: 'finder' })}>Solute finder: every element in {base}, with composition windows <ArrowRight size={11} /></button>
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('design', { s: base })}>Solubility map of {base} <ArrowRight size={11} /></button>
          {formula && <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('design', { f: formula })}>Multicomponent designer, prefilled {formula} <ArrowRight size={11} /></button>}
          {inPairs.length >= 2 && <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('space', { e: [base, ...inPairs].join(',') })}>Alloy Space: {[base, ...inPairs].join('-')} <ArrowRight size={11} /></button>}
          {hasTern && <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('maps', { s: tern })}>Phase map {tern} <ArrowRight size={11} /></button>}
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => go('table', { a: base })}>{base} with every partner <ArrowRight size={11} /></button>
        </div>
        <div className="text-[11px] text-[var(--dim)] leading-relaxed">The designer is prefilled with 5 at.% of each ticked element as a starting point to edit, not a recommendation. {tern && !hasTern ? `No phase map exists for ${tern}. ` : ''}Phase Maps are extrapolated from binary assessments only (no ternary parameters, no ternary compounds); in the site’s own validation they were no better than the majority guess, so read them as a sketch of the binaries, not as a ternary diagram.</div>
      </div>
      {base === 'Ti' ? (near.length > 0 && (
        <div><div className="text-[11.5px] mb-1"><b>Measured titanium alloys nearest to {sel.m.comp && sel.m.family === 'ti' ? sel.m.name : `Ti with 5 wt.% each of ${pick.join(', ')}`}</b> <BasisBadge basis="measured" title={data.meta.basis.measured} /> <span className="text-[var(--dim)]">(sum of absolute wt.% differences; static properties only, no fatigue data)</span></div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Nearest measured titanium alloys"><table className="w-full text-[12px]"><thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">alloy</th><th className="text-left font-normal">condition, phases</th><th className="text-right font-normal">Δ wt.%</th><th className="text-right font-normal pl-2">σ_y (MPa)</th><th className="text-right font-normal pl-2">σ_u (MPa)</th><th className="text-right font-normal pl-2">E (GPa)</th><th className="pl-2" /></tr></thead>
            <tbody>{near.map(({ m, d }) => <tr key={m.id} className="border-t border-[var(--border)]"><td className="py-1 pr-2 whitespace-nowrap">{m.name}</td><td className="pr-2 text-[11px] text-[var(--dim)]">{(m.cond || []).join(', ')}{m.phases ? ` · ${m.phases.join(', ')}` : ''}</td><td className="text-right mono">{d.toFixed(1)}</td><td className="text-right mono pl-2">{m.props.sy ? fmtNum(lo(m.props.sy)) : '–'}</td><td className="text-right mono pl-2">{m.props.uts ? fmtNum(lo(m.props.uts)) : '–'}</td><td className="text-right mono pl-2">{m.props.E ? fmtNum(lo(m.props.E)) : '–'}</td>
              <td className="pl-2 whitespace-nowrap"><button className="link text-[11px]" onClick={() => navigate('machine', { ...Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1] || '')), m: m.id }, true)}>use</button></td></tr>)}</tbody></table></div>
        </div>)) : <div className="text-[11px] text-[var(--dim)]">Measured alloys near a composition are available for titanium only (the open Zenodo set); no such open composition set is pinned for {base}.</div>}
    </div>
  )
}
