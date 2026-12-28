// Closed-form machine-element analysis for the Machine elements page. Pure functions, SI units inside (N, m, Pa, kg/m³, rad/s).
// Every formula is listed with its open source, page and derivation in docs/MACHINE_ELEMENTS.md; the tag after each line here
// (e.g. "RP1123 eq. 18") is the row of that document. An independent Python re-implementation (scripts/verify_machine.py)
// is compared with this file on shared input vectors and on the worked examples of the sources.
// There is no finite-element analysis here: these are textbook closed forms for preliminary sizing.

const PI = Math.PI, SQ3 = Math.sqrt(3)
export const KSI = 6.894757e6
const pos = x => x != null && isFinite(x) && x > 0

// ---------------------------------------------------------------- fatigue data
// standard normal quantile (Acklam's rational approximation, |error| < 1.2e-9)
export function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239]
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]
  const pl = 0.02425
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  if (p > 1 - pl) return -normInv(1 - p)
  const q = p - 0.5, r = q * q
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}
// MIL-HDBK-5J best-fit equation: Log Nf = A1 - A2 log10(Seq - A4); Seq = Smax (1-R)^A3, or Seq = Sa + c Sm - off. Stress in ksi.
const seqFactor = (eq, R) => (!eq.seq ? 1 : eq.seq.type === 'walker' ? Math.pow(1 - R, eq.seq.A3) : (1 - R) / 2 + eq.seq.c * (1 + R) / 2)
const seqOff = eq => (eq.seq && eq.seq.type === 'sa_sm' ? eq.seq.off : 0)
// maximum stress (ksi) of the fitted curve at life N and stress ratio R
export function snSmax(eq, N, R) { return (eq.A4 + Math.pow(10, (eq.A1 - Math.log10(N)) / eq.A2) + seqOff(eq)) / seqFactor(eq, R) }
// life of the fitted curve at maximum stress Smax (ksi) and stress ratio R; Infinity at or below the fatigue-limit term A4
export function snLife(eq, Smax, R) { const x = Smax * seqFactor(eq, R) - seqOff(eq) - eq.A4; return x > 0 ? Math.pow(10, eq.A1 - eq.A2 * Math.log10(x)) : Infinity }
// the equation of a curve to use at stress ratio R: one whose printed range holds R, else one printed without a range, else the nearest range
export function snPick(curve, R) {
  const us = curve.eqs.filter(e => e.usable)
  if (!us.length) return null
  const inR = us.find(e => e.r_lo != null && R >= e.r_lo - 1e-9 && R <= e.r_hi + 1e-9)
  if (inR) return { eq: inR, R, exact: true }
  const free = us.find(e => e.r_lo == null)
  if (free) return { eq: free, R, exact: false }
  let best = null
  for (const e of us) { const r = R < e.r_lo ? e.r_lo : e.r_hi; if (!best || Math.abs(r - R) < Math.abs(best.R - R)) best = { eq: e, R: r, exact: false, moved: true } }
  return best
}
// fully reversed (R = -1) fatigue strength of the polished specimen at N cycles, Pa. If the curve was not fitted at R = -1 the
// nearest fitted stress ratio is used and converted with the modified Goodman line (derived step, flagged).
export function snReversed(curve, N) {
  const pk = snPick(curve, -1)
  if (!pk) return null
  const tus = curve.tus_ksi ? (curve.tus_ksi[0] + curve.tus_ksi[1]) / 2 : null
  let S = snSmax(pk.eq, N, pk.R), conv = false
  if (pk.moved) {
    if (!tus) return null
    const Sa = S * (1 - pk.R) / 2, Sm = S * (1 + pk.R) / 2
    S = Sa / (1 - Sm / tus); conv = true                                   // Goodman, RP1123 eq. 9
  }
  const capped = tus != null && S > tus
  if (capped) S = tus
  return { S: S * KSI, R: pk.R, conv, noRange: !pk.exact && !pk.moved, capped, raw: pk.eq.raw }
}
// steels without a curve: RP1123 eq. 20 (fatigue limit) and eq. 27 with the S-N line of p. 18 below 1e6 cycles
export function steelReversed(su, N) {
  const lim = su <= 1400e6 ? 0.5 * su : 700e6                              // RP1123 eq. 20
  if (N >= 1e6) return lim
  const s1 = su + 345e6                                                    // RP1123 eq. 27
  const b = Math.log10(s1 / lim) / 6                                       // RP1123 p. 18
  return s1 * Math.pow(N, -b)
}
// fat: { kind: 'sn', curve } | { kind: 'steel' } | null   ->  S*(N), Pa (polished specimen, fully reversed), or null
export function fatigueStrength(fat, mat, N) {
  if (!fat || !pos(N)) return null
  if (fat.kind === 'sn') { const r = snReversed(fat.curve, N); return r ? r.S : null }
  if (fat.kind === 'steel') return pos(mat.su) ? steelReversed(mat.su, N) : null
  return null
}

// ---------------------------------------------------------------- factors shared by the elements
export const sizeFactor = dmm => (dmm <= 7.6 ? 1 : dmm <= 50 ? Math.pow(dmm / 7.6, -0.068) : 1.85 * Math.pow(dmm, -0.19))   // RP1123 eqs. 21, 22
export const reliabilityFactor = (rel, s = 0.08) => 1 - s * normInv(rel)                                                  // RP1123 Table III
export const neuberQ = (sqrtA, r) => (pos(r) ? 1 / (1 + sqrtA / Math.sqrt(r)) : 1)                                         // TN2805 eq. 1 with zero flank angle
export const fatigueKf = (Kt, q) => 1 + q * (Kt - 1)                                                                     // RP1123 eq. 24
const vonMises = (s1, s2, s3) => Math.sqrt(((s1 - s2) ** 2 + (s2 - s3) ** 2 + (s3 - s1) ** 2) / 2)
const goodman = (sa, sm, Se, su) => 1 / (sa / Se + sm / su)                                                               // RP1123 eq. 9
// life at which a fatigue factor of safety falls to 1: bisection on log10 N between 1e3 and 1e9
export function lifeAt(nOfN) {
  const f = x => nOfN(Math.pow(10, x))
  const hiN = f(9), loN = f(3)
  if (hiN == null || loN == null || !isFinite(hiN) || !isFinite(loN)) return null
  if (hiN >= 1) return Infinity
  if (loN < 1) return 0
  let a = 3, b = 9
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(m) >= 1) a = m; else b = m }
  return Math.pow(10, (a + b) / 2)
}
const marin = (inp, dmm) => (inp.ka ?? 1) * (dmm == null ? 1 : sizeFactor(dmm)) * reliabilityFactor(inp.rel ?? 0.5) * (inp.kd ?? 1) * (inp.kmisc ?? 1)   // RP1123 eq. 19

// ---------------------------------------------------------------- 1. shaft: bending + torsion (+ axial force, static only)
export function shaft(inp, mat, fat) {
  const { d, di = 0, L, mode } = inp
  const al = di / d, B = 1 / (1 - al ** 4), Z = 32 * B / (PI * d ** 3)                                   // RP1123 eqs. 3, 4
  const Mm = mode === 'general' ? inp.Mm : mode === 'static' ? inp.M : 0, Ma = mode === 'general' ? inp.Ma : mode === 'reversed' ? inp.M : 0
  const Tm = mode === 'general' ? inp.Tm : inp.T, Ta = mode === 'general' ? inp.Ta : 0
  const F = mode === 'static' ? (inp.F || 0) : 0
  const Mp = Mm + Ma, Tp = Tm + Ta
  const v = { B, sig_nom: Z * Mp, tau_nom: Z * Tp / 2 }
  v.sig_ef = Z * Math.sqrt((Mp + F * d * (1 + al * al) / 8) ** 2 + 0.75 * Tp * Tp)                        // RP1123 eq. 5
  v.vol = PI / 4 * (d * d - di * di) * L
  v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  v.n_static = pos(mat.sy) ? mat.sy / v.sig_ef : null
  v.twist = pos(mat.G) ? Tp * L / (mat.G * PI * (d ** 4 - di ** 4) / 32) : null
  const dReqStatic = FS => { let x = d; for (let i = 0; i < 40; i++) x = Math.cbrt(FS / mat.sy * 32 * B / PI * Math.sqrt((Mp + F * x * (1 + al * al) / 8) ** 2 + 0.75 * Tp * Tp)); return x }   // RP1123 eq. 6
  v.d_req_static = pos(mat.sy) && pos(inp.FS) ? dReqStatic(inp.FS) : null
  if (mode !== 'static') {
    const q = neuberQ(inp.sqrtA || 0, inp.rNotch)
    v.q = q; v.Kf = fatigueKf(inp.Kt ?? 1, q); v.Kfs = fatigueKf(inp.Kts ?? 1, q)
    v.kb = sizeFactor(d * 1e3); v.kc = reliabilityFactor(inp.rel ?? 0.5)
    v.sig_rev_eq = Z * Math.sqrt((v.Kf * Ma) ** 2 + 0.75 * (v.Kfs * Ta) ** 2) / marin(inp, d * 1e3)       // notch stress amplitude over the Marin factors
    const ok = pos(mat.sy) && pos(mat.su)
    const nAt = (N, dd = d) => {
      const S = fatigueStrength(fat, mat, N)
      if (S == null || !ok) return null
      const mk = marin(inp, dd * 1e3), sf = mk * S / v.Kf, sft = mk * S / v.Kfs, Zd = 32 * B / (PI * dd ** 3)
      const g = 1 / (Zd * Math.sqrt((Mm / mat.su + Ma / sf) ** 2 + 0.75 * (Tm / mat.sy + Ta / sft) ** 2))             // RP1123 eq. 18
      const e = 1 / (Zd * Math.sqrt((Ma / sf) ** 2 + 0.75 * (Ta / sft) ** 2 + (Mm * Mm + 0.75 * Tm * Tm) / mat.sy ** 2))   // RP1123 eq. 17, general form
      return { g, e, S, sf }
    }
    const r = nAt(inp.N)
    if (r) {
      v.S_spec = r.S; v.sig_f = r.sf; v.n_goodman = r.g; v.n_elliptic = r.e
      v.n_fatigue = inp.crit === 'elliptic' ? r.e : r.g
      v.life = lifeAt(N => { const x = nAt(N); return x ? (inp.crit === 'elliptic' ? x.e : x.g) : null })
      if (pos(inp.FS)) { let x = d; for (let i = 0; i < 60; i++) { const n = nAt(inp.N, x); x = x * Math.cbrt(inp.FS / (inp.crit === 'elliptic' ? n.e : n.g)) } v.d_req_fatigue = x }
    } else v.n_fatigue = null
  }
  v.req_sy = pos(inp.FS) ? inp.FS * v.sig_ef : null
  v.req_S = mode !== 'static' && pos(inp.FS) ? inp.FS * v.sig_rev_eq : null
  return v
}
// RP1123 eq. 28: polished-specimen fatigue limit corrected for mean bending moment and mean torque (solid shaft)
export const meanCorrectedLimit = (S, d, Tm, Mm, sy, su) => S * (Math.sqrt(1 - 77.8 * (Tm / (d ** 3 * sy)) ** 2) - 10.2 * Mm / (d ** 3 * su))
// RP1123 p. 18 and eq. 31: S-N exponent and Miner's rule for a bending schedule [[fraction of the Nf cycles, moment], ...]
export const snExponent = (sf1, sf, decades = 6) => Math.log10(sf1 / sf) / decades
export const minerDiameter = (FS, sf, b, sched) => Math.cbrt(32 * FS / (PI * sf) * Math.pow(sched.reduce((s, [frac, M]) => s + frac * Math.pow(M, 1 / b), 0), b))

// ---------------------------------------------------------------- 2. helical compression spring, round wire
export const wahl = C => (4 * C - 1) / (4 * C - 4) + 0.615 / C                  // ASM1 B3 p. 2
export const bergstrasser = C => (4 * C + 2) / (4 * C - 3)                      // Cakmak et al. 2022 eq. 8b
export function spring(inp, mat, fat) {
  const { d, D, Na, nEnd = 2, L0, Pmax, mode } = inp
  const Pmin = mode === 'static' ? Pmax : mode === 'reversed' ? 0 : inp.Pmin
  const G = pos(mat.G) ? mat.G : pos(mat.E) ? mat.E / 2.6 : null              // E / (2 (1 + 0.3)) when no shear modulus is tabulated (flagged in the page)
  const C = D / d, K = inp.factor === 'berg' ? bergstrasser(C) : wahl(C)
  const v = { C, K, Kw: wahl(C), Kb: bergstrasser(C), G_est: !pos(mat.G) }
  const tau = P => K * 8 * P * D / (PI * d ** 3)                                 // ASM1 B3 eqs. 1, 2
  v.tau_unc = 8 * Pmax * D / (PI * d ** 3); v.tau_max = tau(Pmax)
  v.Ls = (Na + nEnd) * d
  v.wire = PI * D * (Na + nEnd); v.vol = v.wire * PI * d * d / 4; v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  if (G) {
    v.rate = G * d ** 4 / (8 * Na * D ** 3)                                      // ASM1 B3 eq. 5
    v.defl = Pmax / v.rate                                                       // ASM1 B3 eq. 3
    v.L_load = L0 - v.defl; v.clash = L0 - v.defl - v.Ls
    v.P_solid = v.rate * (L0 - v.Ls); v.tau_solid = tau(v.P_solid)
    v.energy = 0.5 * Pmax * v.defl
    if (pos(mat.E) && mat.E > G) {                                               // Haringx buckling (derived, approximate)
      const C1 = mat.E / (2 * (mat.E - G)), C2 = 2 * PI * PI * (mat.E - G) / (2 * G + mat.E), lam = (inp.alpha ?? 0.5) * L0 / D
      v.L0_stable = PI * D / (inp.alpha ?? 0.5) * Math.sqrt(2 * (mat.E - G) / (2 * G + mat.E))
      v.defl_cr = lam * lam > C2 ? L0 * C1 * (1 - Math.sqrt(1 - C2 / (lam * lam))) : Infinity
      v.n_buckle = v.defl_cr / v.defl
    }
  }
  const ty = pos(inp.tauAllow) ? inp.tauAllow : pos(mat.sy) ? mat.sy / SQ3 : null    // RP1123 p. 8 (distortion energy) unless an allowable is entered
  v.tau_y = ty; v.n_static = ty ? ty / v.tau_max : null
  v.req_sy = pos(inp.FS) ? inp.FS * v.tau_max * SQ3 : null
  if (mode !== 'static') {
    v.tau_a = tau((Pmax - Pmin) / 2); v.tau_m = tau((Pmax + Pmin) / 2)
    const mk = marin(inp, d * 1e3), ssu = pos(inp.Ssu) ? inp.Ssu : pos(mat.su) ? mat.su / SQ3 : null
    const nAt = N => {
      const S = pos(inp.Sse) ? inp.Sse : (() => { const s = fatigueStrength(fat, mat, N); return s == null ? null : mk * s / SQ3 })()
      return S == null || !ssu ? null : { n: goodman(v.tau_a, v.tau_m, S, ssu), S }
    }
    const r = nAt(inp.N)
    v.S_se = r ? r.S : null; v.n_fatigue = r ? r.n : null
    v.life = r && !pos(inp.Sse) ? lifeAt(N => nAt(N)?.n ?? null) : null
    v.req_S = pos(inp.FS) ? inp.FS * v.tau_a * SQ3 / mk : null
  }
  return v
}

// ---------------------------------------------------------------- 3. preloaded bolted joint, axial load
export function bolt(inp, mat, fat) {
  const { D, p, L, Ej, T, K, u = 0.25, relax = 0.05, nl = 0.5, Pmax, mode } = inp
  const Pmin = mode === 'static' ? Pmax : mode === 'reversed' ? 0 : inp.Pmin
  const v = {}
  v.At = PI / 4 * (D - 0.9743 * p) ** 2                                          // TM106943 eq. 4
  v.A = PI / 4 * D * D
  v.P0 = T / (K * D)                                                             // TM106943 eq. 1
  v.P0max = v.P0 * (1 + u); v.P0min = v.P0 * (1 - u) / (1 + relax)               // TM106943 eqs. 11-16
  v.Kj = inp.config === 'tapped' ? PI * Ej * D / Math.log(5 * (2 * L + 0.5 * D) / (2 * L + 2.5 * D))     // TM106943 eq. 44
    : PI * Ej * D / (2 * Math.log(5 * (L + 0.5 * D) / (L + 2.5 * D)))            // TM106943 eq. 33
  v.vol = v.A * L; v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  v.sig_pre = v.P0max / v.At
  if (!pos(mat.E)) return v
  v.Kb = v.A * mat.E / L                                                         // TM106943 eq. 32
  v.phi = v.Kb / (v.Kb + v.Kj)                                                   // TM106943 eq. 29
  v.dPb = nl * v.phi * Pmax                                                      // TM106943 eq. 30
  v.Pb = v.P0max + v.dPb                                                         // TM106943 eq. 17 with SF = 1
  v.P_sep = (1 - nl * v.phi) * Pmax                                              // TM106943 eq. 67
  v.n_sep = v.P0min / v.P_sep                                                    // TM106943 eq. 68 as a factor
  v.sig_b = v.Pb / v.At
  v.pre_frac = pos(mat.sy) ? v.P0max / (mat.sy * v.At) : null
  v.n_static = pos(mat.sy) ? (mat.sy * v.At - v.P0max) / v.dPb : null            // factor on the external load at which the bolt yields
  v.n_ult = pos(mat.su) ? (mat.su * v.At - v.P0max) / v.dPb : null
  v.req_sy = pos(inp.FS) ? (v.P0max + inp.FS * v.dPb) / v.At : null
  if (mode !== 'static') {
    v.sig_a = nl * v.phi * (Pmax - Pmin) / (2 * v.At)
    v.sig_m = (v.P0 + nl * v.phi * (Pmax + Pmin) / 2) / v.At
    const mk = marin(inp, D * 1e3), Kf = inp.Kf ?? 1
    const nAt = N => { const S = fatigueStrength(fat, mat, N); return S == null || !pos(mat.su) ? null : { n: (mk * S / Kf) * (1 - v.sig_m / mat.su) / v.sig_a, S: mk * S / Kf } }   // Goodman amplitude at the actual mean stress
    const r = nAt(inp.N)
    v.S_e = r ? r.S : null; v.n_fatigue = r ? r.n : null
    v.life = r ? lifeAt(N => nAt(N)?.n ?? null) : null
    v.req_S = pos(inp.FS) ? inp.FS * v.sig_a * Kf / mk : null
  }
  return v
}

// ---------------------------------------------------------------- 4. thick-walled cylinder (Lamé)
export const lameR = (r, a, b, pi, po) => (a * a * pi - b * b * po) / (b * b - a * a) - a * a * b * b * (pi - po) / ((b * b - a * a) * r * r)   // AFFDL eq. 8-35
export const lameT = (r, a, b, pi, po) => (a * a * pi - b * b * po) / (b * b - a * a) + a * a * b * b * (pi - po) / ((b * b - a * a) * r * r)   // Lamé (AFFDL eq. 8-36 is misprinted)
export function cylinder(inp, mat, fat) {
  const { a, b, L, pi, po = 0, closed = true, mode } = inp
  const piMin = mode === 'static' ? pi : mode === 'reversed' ? 0 : inp.piMin
  const sz = (p1, p2) => (closed ? (p1 * a * a - p2 * b * b) / (b * b - a * a) : 0)                    // AFFDL eq. 8-37
  const vm = (r, p1, p2) => vonMises(lameT(r, a, b, p1, p2), lameR(r, a, b, p1, p2), sz(p1, p2))
  const v = { st_a: lameT(a, a, b, pi, po), st_b: lameT(b, a, b, pi, po), sr_a: lameR(a, a, b, pi, po), sr_b: lameR(b, a, b, pi, po), sz: sz(pi, po) }
  v.tau_max = Math.max(...[a, b].map(r => { const s = [lameT(r, a, b, pi, po), lameR(r, a, b, pi, po), sz(pi, po)]; return (Math.max(...s) - Math.min(...s)) / 2 }))   // AFFDL eq. 8-40 when po = 0
  v.vm_a = vm(a, pi, po); v.vm_b = vm(b, pi, po); v.vm = Math.max(v.vm_a, v.vm_b)
  v.thin = a / (b - a)                                                                               // AFFDL p. 8-68: thin-wall theory holds from 10 upward
  v.vol = PI * (b * b - a * a) * L; v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  v.n_static = pos(mat.sy) ? mat.sy / v.vm : null
  v.req_sy = pos(inp.FS) ? inp.FS * v.vm : null
  if (mode !== 'static') {
    v.vm_alt = vm(a, (pi - piMin) / 2, 0); v.vm_mean = vm(a, (pi + piMin) / 2, po)
    const mk = marin(inp, null), Kf = inp.Kf ?? 1
    const nAt = N => { const S = fatigueStrength(fat, mat, N); return S == null || !pos(mat.su) ? null : { n: goodman(v.vm_alt, v.vm_mean, mk * S / Kf, mat.su), S: mk * S / Kf } }
    const r = nAt(inp.N)
    v.S_e = r ? r.S : null; v.n_fatigue = r ? r.n : null; v.life = r ? lifeAt(N => nAt(N)?.n ?? null) : null
    v.req_S = pos(inp.FS) ? inp.FS * v.vm_alt * Kf / mk : null
  }
  return v
}
// ---------------------------------------------------------------- 4b. shrink (press) fit: hub of material `mat` on a shaft
export function shrinkFit(inp, mat) {
  const { A = 0, R, C, Lf, delta, Es, nus = 0.3, nuh = 0.3, mu = 0.15 } = inp     // delta: RADIAL interference
  const v = { vol: PI * (C * C - R * R) * Lf }
  v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  if (!pos(mat.E)) return v
  v.p = delta / (R / mat.E * ((C * C + R * R) / (C * C - R * R) + nuh) + R / Es * ((R * R + A * A) / (R * R - A * A) - nus))   // AFFDL eqs. 9-36 to 9-38
  v.st_hub = v.p * (C * C + R * R) / (C * C - R * R)                             // AFFDL p. 9-39
  v.vm_hub = vonMises(v.st_hub, -v.p, 0)
  v.st_shaft = A > 0 ? -2 * v.p * R * R / (R * R - A * A) : -v.p               // AFFDL p. 9-39 (solid shaft: uniform -p)
  v.T_cap = 2 * PI * R * R * Lf * mu * v.p                                       // derived: friction on the fit surface
  v.F_cap = 2 * PI * R * Lf * mu * v.p
  v.n_static = pos(mat.sy) ? mat.sy / v.vm_hub : null
  v.n_slip = pos(inp.Treq) ? v.T_cap / inp.Treq : null
  v.req_sy = pos(inp.FS) ? inp.FS * v.vm_hub : null
  return v
}

// ---------------------------------------------------------------- 5. rotating disk / flywheel (uniform thickness)
export const diskKs = (shape, x, nu) => (shape === 'solid' ? 2 / (3 + nu) : shape === 'rim' ? (1 + x * x) / 4 : (x * x + 1) / (3 + nu + x * x * (1 - nu)))   // TND8185 app. B; solid disk derived
export const diskCoef = (shape, x, nu) => (shape === 'solid' ? (3 + nu) / 8 : shape === 'rim' ? 1 : (3 + nu) / 4 * (1 + x * x * (1 - nu) / (3 + nu)))      // sigma_max / (rho w² b²)
export function diskStress(r, a, b, nu, rho, w) {                               // classical plane-stress distribution (derived)
  const k = (3 + nu) / 8 * rho * w * w
  if (!(a > 0)) return { sr: k * (b * b - r * r), st: k * (b * b - (1 + 3 * nu) / (3 + nu) * r * r) }
  return { sr: k * (b * b + a * a - a * a * b * b / (r * r) - r * r), st: k * (b * b + a * a + a * a * b * b / (r * r) - (1 + 3 * nu) / (3 + nu) * r * r) }
}
export function disk(inp, mat, fat) {
  const { b, t, rpm, nu = 0.3, shape, mode } = inp
  const a = shape === 'solid' ? 0 : inp.a
  const w = 2 * PI * rpm / 60, x = a / b
  const v = { w, Ks: diskKs(shape, x, nu), coef: diskCoef(shape, x, nu) }
  v.vol = PI * (b * b - a * a) * t; v.tip = w * b
  v.e_limit = pos(mat.sy) && pos(mat.rho) ? v.Ks * mat.sy / mat.rho : null       // TND8185 p. 8, per unit mass
  if (!pos(mat.rho)) return v
  v.mass = mat.rho * v.vol
  v.sig_max = v.coef * mat.rho * w * w * b * b                                   // TND8185 app. B
  v.KE = 0.25 * v.mass * w * w * (b * b + a * a)                                 // TND8185 app. B
  v.e_mass = v.KE / v.mass
  v.n_static = pos(mat.sy) ? mat.sy / v.sig_max : null
  v.rpm_yield = pos(mat.sy) ? rpm * Math.sqrt(mat.sy / v.sig_max) : null
  v.req_sy = pos(inp.FS) ? inp.FS * v.sig_max : null
  if (mode !== 'static') {
    const lo = mode === 'reversed' ? 0 : v.sig_max * (inp.rpmMin / rpm) ** 2
    v.sig_a = (v.sig_max - lo) / 2; v.sig_m = (v.sig_max + lo) / 2
    const mk = marin(inp, null), Kf = inp.Kf ?? 1
    const nAt = N => { const S = fatigueStrength(fat, mat, N); return S == null || !pos(mat.su) ? null : { n: goodman(v.sig_a, v.sig_m, mk * S / Kf, mat.su), S: mk * S / Kf } }
    const r = nAt(inp.N)
    v.S_e = r ? r.S : null; v.n_fatigue = r ? r.n : null; v.life = r ? lifeAt(N => nAt(N)?.n ?? null) : null
    v.req_S = pos(inp.FS) ? inp.FS * v.sig_a * Kf / mk : null
  }
  return v
}

// ---------------------------------------------------------------- 6. column: Euler / Johnson
export const END_FIXITY = [['fixed-free', 0.25], ['pinned-pinned', 1], ['fixed-pinned', 2.05], ['fixed-fixed', 4]]     // AFFDL Table 2-1
export function columnStress(s, E, Fco) {                                        // failing stress at effective slenderness s
  const scr = PI * Math.sqrt(2 * E / Fco)                                        // AFFDL eq. 2-12
  return s < scr ? Fco * (1 - Fco * s * s / (4 * PI * PI * E)) : PI * PI * E / (s * s)   // AFFDL eqs. 2-10, 2-1
}
export function column(inp, mat) {
  const { L, C = 1, P, section } = inp
  let A, I
  if (section === 'rect') { const lo = Math.min(inp.bw, inp.h), hi = Math.max(inp.bw, inp.h); A = lo * hi; I = hi * lo ** 3 / 12 }
  else { const di = section === 'tube' ? inp.di : 0; A = PI / 4 * (inp.d ** 2 - di ** 2); I = PI / 64 * (inp.d ** 4 - di ** 4) }
  const v = { A, I, rg: Math.sqrt(I / A) }
  v.Le = L / Math.sqrt(C)                                                        // AFFDL eq. 2-2
  v.slender = v.Le / v.rg
  v.vol = A * L; v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  v.sig = P / A
  if (!pos(mat.E)) return v
  v.F_euler = PI * PI * mat.E / v.slender ** 2                                   // AFFDL eq. 2-1
  if (pos(mat.sy)) {
    v.s_cr = PI * Math.sqrt(2 * mat.E / mat.sy)
    v.johnson = v.slender < v.s_cr
    v.F_col = columnStress(v.slender, mat.E, mat.sy)
    v.P_cr = v.F_col * A; v.n_static = v.P_cr / P; v.n_squash = mat.sy * A / P
  } else { v.P_euler = v.F_euler * A; v.n_euler = v.P_euler / P }
  v.req_E = pos(inp.FS) ? inp.FS * P * v.slender ** 2 / (PI * PI * A) : null     // Euler: E needed for the factor of safety
  v.req_sy = pos(inp.FS) ? inp.FS * P / A : null                                 // short-column floor
  return v
}

// ---------------------------------------------------------------- 7. spur gear pair (pinion of material `mat`)
export const hertzCylinders = (wLine, r1, r2, E1, nu1, E2, nu2) => Math.sqrt(wLine / PI * (1 / r1 + 1 / r2) / ((1 - nu1 * nu1) / E1 + (1 - nu2 * nu2) / E2))   // AFFDL 11.6; SAVAGE eq. 48
// path of contact, base pitch, contact ratio and the loaded profile length of the pinion in single-tooth contact (RP1152 pp. 35-36; lengths in the unit given)
export function meshGeometry(rp1, rp2, rb1, rb2, ra1, ra2, N1, phi) {
  const Z = Math.sqrt(ra1 ** 2 - rb1 ** 2) + Math.sqrt(ra2 ** 2 - rb2 ** 2) - (rp1 + rp2) * Math.sin(phi)
  const pb = 2 * PI * rb1 / N1
  const eps_c = ((rp1 + rp2) * Math.sin(phi) - Math.sqrt(ra2 ** 2 - rb2 ** 2)) / rb1, eps_L = (Z - pb) / rb1, eps_H = (2 * pb - Z) / rb1
  return { Z, pb, mc: Z / pb, eps_c, eps_L, eps_H, l1: rb1 * eps_H * (eps_c + eps_L + eps_H / 2) }
}
// RP1152 eq. 68: 10 % life of one tooth in millions of stress cycles; WN in N, face width, curvature sum and profile length in mm. AISI 9310 only
export const pittingT10 = (WN, Fe, sumRho, l) => 6.44e9 * Math.pow(WN, -4.3) * Math.pow(Fe, 3.9) * Math.pow(sumRho, -5) * Math.pow(l, -0.4)
export function gear(inp, mat, fat) {
  const { m, N1, N2, F, T, Y, rpm, mode } = inp
  const phi = (inp.phi ?? 20) * PI / 180, Ka = inp.Ka ?? 1, Ks = inp.Ks ?? 1, Km = inp.Km ?? 1, Kv = inp.Kv ?? 1
  const v = {}
  v.rp1 = N1 * m / 2; v.rp2 = N2 * m / 2                                         // RP1152 p. 36
  v.rb1 = v.rp1 * Math.cos(phi); v.rb2 = v.rp2 * Math.cos(phi)
  v.ra1 = v.rp1 + m; v.ra2 = v.rp2 + m
  v.Wt = T / v.rp1; v.WN = v.Wt / Math.cos(phi)                                  // RP1152 p. 29, p. 36
  v.vel = pos(rpm) ? 2 * PI * rpm / 60 * v.rp1 : null
  v.power = pos(rpm) ? T * 2 * PI * rpm / 60 : null
  const mesh = meshGeometry(v.rp1, v.rp2, v.rb1, v.rb2, v.ra1, v.ra2, N1, phi)
  v.Z = mesh.Z; v.pb = mesh.pb; v.mc = mesh.mc
  v.Kload = Ka * Ks * Km / Kv
  v.Sb = v.Wt / (F * m * Y) * v.Kload                                            // RP1152 eqs. 52, 53
  v.vol = PI * v.rp1 ** 2 * F; v.mass = pos(mat.rho) ? mat.rho * v.vol : null
  v.n_static = pos(mat.sy) ? mat.sy / v.Sb : null
  v.req_sy = pos(inp.FS) ? inp.FS * v.Sb : null
  if (pos(mat.E)) {
    const E2 = pos(inp.E2) ? inp.E2 : mat.E, nu = inp.nu ?? 0.3, nu2 = inp.nu2 ?? nu
    v.sigH = hertzCylinders(v.Wt * v.Kload / (F * Math.cos(phi)), v.rp1 * Math.sin(phi), v.rp2 * Math.sin(phi), mat.E, nu, E2, nu2)   // SAVAGE eq. 48 at the pitch point
    v.n_contact = pos(inp.sigHallow) ? (inp.sigHallow / v.sigH) ** 2 : null        // factor on load
  }
  if (pos(inp.Sat)) v.n_at = (mode === 'reversed' ? 0.7 : 1) * inp.Sat / v.Sb    // RP1152 p. 31: 70 % for reverse bending
  if (mode !== 'static') {
    v.sig_a = mode === 'reversed' ? v.Sb : v.Sb / 2; v.sig_m = mode === 'reversed' ? 0 : v.Sb / 2   // one-direction tooth load is repeated (R = 0); an idler is reversed
    const mk = marin(inp, null), Kf = inp.Kf ?? 1
    const nAt = N => { const S = fatigueStrength(fat, mat, N); return S == null || !pos(mat.su) ? null : { n: goodman(v.sig_a, v.sig_m, mk * S / Kf, mat.su), S: mk * S / Kf } }
    const r = nAt(inp.N)
    v.S_e = r ? r.S : null; v.n_fatigue = r ? r.n : null; v.life = r ? lifeAt(N => nAt(N)?.n ?? null) : null
    v.req_S = pos(inp.FS) ? inp.FS * v.sig_a * Kf / mk : null
  }
  // NASA surface-pitting life, carburized AISI 9310 only (RP1152 eqs. 67-71); lengths in mm, load in N
  if (v.mc > 1 && v.mc < 2) {
    const mm = 1e3
    v.sum_rho = (1 / (v.rp1 * mm) + 1 / (v.rp2 * mm)) / Math.sin(phi)                                    // RP1152 eq. 69
    v.eps_c = mesh.eps_c; v.eps_L = mesh.eps_L; v.eps_H = mesh.eps_H
    v.l1 = mesh.l1 * mm
    v.T10 = pittingT10(v.WN, F * mm, v.sum_rho, v.l1)                                                   // millions of stress cycles
    v.G10 = v.T10 * Math.pow(N1, -1 / 2.5)                                                              // RP1152 eq. 70, millions of pinion revolutions
    v.T10_hr = pos(rpm) ? v.T10 * 1e6 / rpm / 60 : null
    v.G10_hr = pos(rpm) ? v.G10 * 1e6 / rpm / 60 : null
  }
  return v
}
export const weibullLife = (L10, S, e = 2.5) => L10 * Math.pow(Math.log(1 / S) / Math.log(1 / 0.9), 1 / e)    // RP1152 eq. 67


// ---------------------------------------------------------------- 8. rolling-element bearing: rating life from the ratings the user enters
// No material enters: C, C0, X and Y belong to one bearing of one maker and are typed in (ISO 281, ISO 76 and catalogues are not open sources).
// life at survival probability S over the life at 90 %, two-parameter Weibull distribution of slope e (ZARETSKY eqs. 17, C2b; RP1105 eq. 76)
export const weibullFactor = (S, e) => Math.pow(Math.log(1 / S) / Math.log(1 / 0.9), 1 / e)
export const bearingL10 = (C, P, p) => Math.pow(C / P, p)                                               // ZARETSKY eq. 48, millions of revolutions
export const lifeHours = (Lmillion, rpm) => Lmillion * 1e6 / (60 * rpm)                                   // revolutions over revolutions per hour
export const seriesLife = (L, n, e) => L * Math.pow(n, -1 / e)                                           // ZARETSKY eq. 47 for n equal lives (strict series)
export function rolling(inp) {
  const { Fr, Fa = 0, C, rpm } = inp
  const X = inp.X ?? 1, Y = inp.Y ?? 0, a23 = inp.a23 ?? 1, S = inp.rel ?? 0.9, nb = inp.nb ?? 1
  const roller = inp.mode === 'roller'
  const v = {}
  v.p = roller ? 10 / 3 : 3                                                    // ZARETSKY p. 33; RP1105 p. 33
  v.e = pos(inp.e) ? inp.e : roller ? 9 / 8 : 10 / 9                           // ZARETSKY p. 38: 1.11 ball, 1.125 roller (Lundberg and Palmgren)
  v.P = X * Fr + Y * Fa                                                        // ZARETSKY eq. 3; RP1105 p. 34
  v.CP = C / v.P
  v.L10 = bearingL10(C, v.P, v.p)                                              // ZARETSKY eq. 48
  v.a1 = weibullFactor(S, v.e)
  v.Lna = v.a1 * a23 * v.L10                                                   // ZARETSKY eq. 86
  v.L50 = weibullFactor(0.5, v.e) * a23 * v.L10
  v.Lsys = seriesLife(v.Lna, nb, v.e)                                          // nb identical bearings, the first failure ends the life
  if (pos(rpm)) { v.L10_h = lifeHours(v.L10, rpm); v.Lna_h = lifeHours(v.Lna, rpm); v.L50_h = lifeHours(v.L50, rpm); v.Lsys_h = lifeHours(v.Lsys, rpm) }
  if (pos(inp.Lreq) && pos(rpm)) {
    v.L_req = inp.Lreq * 60 * rpm / 1e6                                        // required life in millions of revolutions
    v.C_req = v.P * Math.pow(v.L_req / (v.a1 * a23 * Math.pow(nb, -1 / v.e)), 1 / v.p)   // eq. 86 solved for C
    v.n_load = C / v.C_req
    v.n_life = v.Lsys_h / inp.Lreq
    v.rel_at = Math.exp(-Math.log(1 / 0.9) * nb * Math.pow(v.L_req / (a23 * v.L10), v.e))   // survival probability of the set at the required life
  }
  v.P0 = pos(inp.P0) ? inp.P0 : v.P                                            // static equivalent load: entered, else the dynamic one (flagged on the page)
  v.s0 = pos(inp.C0) ? inp.C0 / v.P0 : null                                    // RP1105 p. 35: the static load should not exceed C0
  return v
}

// ---------------------------------------------------------------- 9. full hydrodynamic journal bearing, short-bearing (Ocvirk) solution
// TR1157 = NACA Report 1157 (DuBois and Ocvirk, 1953). n: eccentricity ratio; N: rev/s; p': load over projected area; cd: diametral clearance.
export const ocvirkCn = n => (1 - n * n) ** 2 / (PI * n * Math.sqrt(PI * PI * (1 - n * n) + 16 * n * n))    // TR1157 eq. 17: capacity number = S (l/d)²
export const sommerfeldLong = n => (2 + n * n) * Math.sqrt(1 - n * n) / (12 * PI * PI * n)               // TR1157 eq. 32: Sommerfeld number, no end flow, 360° film
// eccentricity ratio at which the decreasing function fn equals x: bisection on (0, 1)
export function eccentricity(fn, x) {
  if (!pos(x)) return null
  let a = 1e-12, b = 1 - 1e-12
  for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (fn(m) > x) a = m; else b = m }
  return (a + b) / 2
}
export function shortBearing(Cn) {
  const n = eccentricity(ocvirkCn, Cn)
  if (n == null) return null
  const phi = Math.atan(PI * Math.sqrt(1 - n * n) / (4 * n))                                              // TR1157 eq. 18: attitude angle
  const thmax = Math.acos((1 - Math.sqrt(1 + 24 * n * n)) / (4 * n))                                      // TR1157 eq. 26: from the widest gap to the peak pressure
  return { n, phi, thmax, alpha: thmax + phi - PI,                                                         // peak pressure ahead of the load line
    k: Cn * 6 * PI * n * Math.sin(thmax) / (1 + n * Math.cos(thmax)) ** 3,                                 // TR1157 eq. 27: peak pressure over p'
    fr: 1 / Math.sqrt(1 - n * n) }                                                                         // TR1157 eq. 21: friction over the Petroff friction
}
export function journal(inp) {
  const { d, l, cd, mu, rpm, W } = inp
  const N = rpm / 60, v = {}
  v.U = PI * d * N                                                             // surface speed
  v.p = W / (l * d)                                                            // unit load on the projected area
  v.ld = l / d
  v.S = mu * N / v.p * (d / cd) ** 2                                           // Sommerfeld number (TR1157 symbols)
  v.Cn = v.S * v.ld ** 2                                                       // TR1157 eq. 17
  const sb = shortBearing(v.Cn)
  v.n = sb.n; v.phi = sb.phi; v.alpha = sb.alpha; v.k = sb.k; v.fr = sb.fr
  v.hmin = cd / 2 * (1 - v.n)                                                  // TR1157 symbols: h_min = c_r (1 - n)
  v.pmax = v.k * v.p
  v.F0 = 2 * PI * PI * mu * d * l * N * (d / cd)                               // TR1157 eq. 22: Petroff friction force (no load, concentric)
  v.F = v.F0 * v.fr                                                            // TR1157 eqs. 19, 21
  v.f0 = v.F0 / W; v.f = v.F / W
  v.fv = v.f * (d / cd) * v.ld ** 2                                            // TR1157 eq. 20: friction variable
  v.T = v.F * d / 2; v.power = v.F * v.U; v.power0 = v.F0 * v.U
  v.Qr = PI * d * l * cd * N / 2 * v.n                                         // TR1157 eq. 23: oil flow the converging film needs
  v.n_long = eccentricity(sommerfeldLong, v.S)                                 // comparison only: bearing without end leakage
  v.hmin_long = cd / 2 * (1 - v.n_long)
  v.pV = v.p * v.U
  v.n_film = pos(inp.hreq) ? v.hmin / inp.hreq : null
  v.n_p = pos(inp.pAllow) ? inp.pAllow / v.p : null
  v.n_pv = pos(inp.pvAllow) ? inp.pvAllow / v.pV : null
  return v
}

export const CALC = { shaft, spring, bolt, cylinder, fit: shrinkFit, disk, column, gear, rolling, journal }
