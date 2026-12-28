#!/usr/bin/env python3
"""Independent verification of src/lib/machine.js (the formulas of the Machine elements page).

A. Every worked example of the open sources (the list of design_research/machine-research/scripts/check_worked_examples.py,
   with the CORRECTED values where a source misprints: docs/MACHINE_ELEMENTS.md section 2) is recomputed by the
   Python re-implementation below AND by the JavaScript through scripts/machine_harness.mjs.
B. Shared input vectors: seeded random inputs for every element and load type; Python and JavaScript must agree on
   every output to 1e-7 relative.
C. Mutation test (--mutate): each listed perturbation of one formula in a copy of machine.js must make B or A fail.

The Python code is written from the formulas in docs/MACHINE_ELEMENTS.md, not translated from the JavaScript: stresses are built
from section properties (I, J, c), the normal quantile comes from statistics.NormalDist, lives from a separate root finder.
Run: CUDA_VISIBLE_DEVICES="" python scripts/verify_machine.py [--mutate]
"""
import json, math, random, subprocess, sys, tempfile, shutil
from math import pi, sqrt, log, log10, sin, cos, radians
from pathlib import Path
from statistics import NormalDist

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / 'src/lib/machine.js'
HARN = ROOT / 'scripts/machine_harness.mjs'
MD = json.load(open(ROOT / 'public/data/machine.json'))
CURVE = {c['fig']: c for c in MD['curves']}
KSI = 6.894757e6
ND = NormalDist()

def node(calls, module=JS):
    r = subprocess.run(['node', str(HARN), str(module)], input=json.dumps(calls), capture_output=True, text=True, timeout=300)
    if r.returncode: raise RuntimeError(r.stderr[:500])
    def dec(o):
        if isinstance(o, dict): return {k: dec(v) for k, v in o.items()}
        if isinstance(o, list): return [dec(v) for v in o]
        return {'inf': math.inf, '-inf': -math.inf, 'nan': math.nan}.get(o, o) if isinstance(o, str) else o
    return dec(json.loads(r.stdout))

# ======================================================================= Python re-implementation
def P(x): return x is not None and x > 0 and math.isfinite(x)

def sn_strength_reversed(curve, N):
    """fully reversed strength (Pa) of the polished specimen from a MIL-HDBK-5J equation set"""
    us = [e for e in curve['eqs'] if e['usable']]
    if not us: return None
    pick, R, moved = None, -1.0, False
    for e in us:
        if e.get('r_lo') is not None and e['r_lo'] - 1e-9 <= -1 <= e['r_hi'] + 1e-9: pick = e; break
    if pick is None:
        for e in us:
            if e.get('r_lo') is None: pick = e; break
    if pick is None:
        cands = [(abs(e['r_lo'] + 1), e) for e in us]; cands.sort(key=lambda t: t[0]); pick = cands[0][1]; R = pick['r_lo']; moved = True
    seq = pick['A4'] + 10 ** ((pick['A1'] - log10(N)) / pick['A2'])
    s = pick['seq']
    if s is None: smax = seq
    elif s['type'] == 'walker': smax = seq / (1 - R) ** s['A3']
    else: smax = (seq + s['off']) / ((1 - R) / 2 + s['c'] * (1 + R) / 2)
    tus = sum(curve['tus_ksi']) / 2 if curve['tus_ksi'] else None
    if moved:
        if tus is None: return None
        sa, sm = smax * (1 - R) / 2, smax * (1 + R) / 2
        smax = sa / (1 - sm / tus)
    if tus is not None: smax = min(smax, tus)
    return smax * KSI
def steel_strength(su, N):
    lim = 0.5 * su if su <= 1400e6 else 700e6
    if N >= 1e6: return lim
    one = su + 345e6
    return one * (lim / one) ** (log10(N) / 6)
def S_star(fat, mat, N):
    if fat is None: return None
    if fat['kind'] == 'sn': return sn_strength_reversed(fat['curve'], N)
    return steel_strength(mat['su'], N) if P(mat.get('su')) else None
def k_size(dmm): return 1.0 if dmm <= 7.6 else (dmm / 7.6) ** -0.068 if dmm <= 50 else 1.85 * dmm ** -0.19
def k_rel(rel): return 1 - 0.08 * ND.inv_cdf(rel)
def k_all(inp, dmm): return inp.get('ka', 1) * (1 if dmm is None else k_size(dmm)) * k_rel(inp.get('rel', 0.5)) * inp.get('kd', 1) * inp.get('kmisc', 1)
def mises(a, b, c): return sqrt(a * a + b * b + c * c - a * b - b * c - c * a)
def life(nf):
    """N where nf(N) = 1, by the secant-free method: scan decades, then bisect"""
    lo, hi = nf(1e3), nf(1e9)
    if lo is None or hi is None: return None
    if hi >= 1: return math.inf
    if lo < 1: return 0
    a, b = 3.0, 9.0
    while b - a > 1e-13:
        m = (a + b) / 2
        if nf(10 ** m) >= 1: a = m
        else: b = m
    return 10 ** ((a + b) / 2)
def load_range(inp, hi_key, lo_key):
    return inp[hi_key] if inp['mode'] == 'static' else 0.0 if inp['mode'] == 'reversed' else inp[lo_key]

def py_shaft(inp, mat, fat):
    do, di, L, mode = inp['d'], inp.get('di', 0), inp['L'], inp['mode']
    I = pi / 64 * (do ** 4 - di ** 4); J = 2 * I; c = do / 2; A = pi / 4 * (do ** 2 - di ** 2)
    if mode == 'general': Mm, Ma, Tm, Ta = inp['Mm'], inp['Ma'], inp['Tm'], inp['Ta']
    elif mode == 'static': Mm, Ma, Tm, Ta = inp['M'], 0, inp['T'], 0
    else: Mm, Ma, Tm, Ta = 0, inp['M'], inp['T'], 0
    F = inp.get('F', 0) if mode == 'static' else 0
    sig = (Mm + Ma) * c / I + F / A; tau = (Tm + Ta) * c / J
    v = dict(sig_nom=(Mm + Ma) * c / I, tau_nom=tau, sig_ef=sqrt(sig ** 2 + 3 * tau ** 2), vol=A * L)
    v['n_static'] = mat['sy'] / v['sig_ef'] if P(mat.get('sy')) else None
    v['twist'] = (Tm + Ta) * L / (mat['G'] * J) if P(mat.get('G')) else None
    v['req_sy'] = inp['FS'] * v['sig_ef']
    if P(mat.get('sy')):       # required diameter, static: root of sy/FS = von Mises(d) at the same bore ratio, by bisection
        r = di / do
        f = lambda x: mat['sy'] / inp['FS'] - sqrt(((Mm + Ma) * 32 / (pi * x ** 3 * (1 - r ** 4)) + F / (pi / 4 * x * x * (1 - r * r))) ** 2 + 3 * ((Tm + Ta) * 16 / (pi * x ** 3 * (1 - r ** 4))) ** 2)
        a, b = 1e-5, 10.0
        for _ in range(200):
            m = (a + b) / 2
            if f(m) > 0: b = m
            else: a = m
        v['d_req_static'] = (a + b) / 2
    if mode != 'static':
        q = 1.0 if not P(inp.get('rNotch')) else 1 / (1 + inp.get('sqrtA', 0) / sqrt(inp['rNotch']))
        Kf, Kfs = 1 + q * (inp.get('Kt', 1) - 1), 1 + q * (inp.get('Kts', 1) - 1)
        v.update(q=q, Kf=Kf, Kfs=Kfs, kb=k_size(do * 1e3), kc=k_rel(inp.get('rel', 0.5)))
        def crit(N, d=do):
            S = S_star(fat, mat, N)
            if S is None or not (P(mat.get('sy')) and P(mat.get('su'))): return None
            Se = k_all(inp, d * 1e3) * S
            r = di / do; Zb = 32 / (pi * d ** 3 * (1 - r ** 4)); Zt = Zb / 2
            # Goodman on each stress, then distortion energy (RP-1123 eq. 18 in stress form)
            eb = Zb * Mm / mat['su'] + Kf * Zb * Ma / Se
            et = sqrt(3) * (Zt * Tm / mat['sy'] + Kfs * Zt * Ta / Se)
            g = 1 / sqrt(eb ** 2 + et ** 2)
            sa = sqrt((Kf * Zb * Ma) ** 2 + 3 * (Kfs * Zt * Ta) ** 2); sm = sqrt((Zb * Mm) ** 2 + 3 * (Zt * Tm) ** 2)
            e = 1 / sqrt((sa / Se) ** 2 + (sm / mat['sy']) ** 2)
            return g, e, S, Se / Kf
        k = 1 if inp.get('crit') == 'elliptic' else 0
        r0 = crit(inp['N'])
        ra = (do / 2) / I
        v['sig_rev_eq'] = sqrt((Kf * Ma * ra) ** 2 + 3 * (Kfs * Ta * ra / 2) ** 2) / k_all(inp, do * 1e3)
        v['req_S'] = inp['FS'] * v['sig_rev_eq']
        if r0:
            v.update(n_goodman=r0[0], n_elliptic=r0[1], S_spec=r0[2], sig_f=r0[3], n_fatigue=r0[k])
            v['life'] = life(lambda N: (crit(N) or [None, None])[k])
            a, b = do * 0.01, do * 100
            for _ in range(200):
                m = sqrt(a * b)
                if crit(inp['N'], m)[k] >= inp['FS']: b = m
                else: a = m
            v['d_req_fatigue'] = sqrt(a * b)
        else: v['n_fatigue'] = None
    return v

def py_spring(inp, mat, fat):
    d, D, Na, ne, L0, Pmax, mode = inp['d'], inp['D'], inp['Na'], inp.get('nEnd', 2), inp['L0'], inp['Pmax'], inp['mode']
    Pmin = load_range(inp, 'Pmax', 'Pmin')
    G = mat['G'] if P(mat.get('G')) else mat['E'] / (2 * (1 + 0.3)) if P(mat.get('E')) else None
    C = D / d; Kw = (4 * C - 1) / (4 * C - 4) + 0.615 / C; Kb = (C + 0.5) / (C - 0.75)
    K = Kb if inp.get('factor') == 'berg' else Kw
    J = pi * d ** 4 / 32
    tq = lambda Pl: K * (Pl * D / 2) * (d / 2) / J          # torsion of the wire by the torque P D / 2
    v = dict(C=C, K=K, Kw=Kw, Kb=Kb, tau_unc=tq(Pmax) / K, tau_max=tq(Pmax), Ls=(Na + ne) * d)
    v['wire'] = pi * D * (Na + ne); v['vol'] = v['wire'] * pi * d * d / 4
    if G:
        # Castigliano: U = T^2 l / (2 G J), T = P D / 2, l = pi D Na  ->  delta = dU/dP
        v['defl'] = Pmax * (D / 2) ** 2 * (pi * D * Na) / (G * J); v['rate'] = Pmax / v['defl']
        v['L_load'] = L0 - v['defl']; v['clash'] = v['L_load'] - v['Ls']; v['P_solid'] = v['rate'] * (L0 - v['Ls']); v['tau_solid'] = tq(v['P_solid'])
        v['energy'] = v['rate'] * v['defl'] ** 2 / 2
        if P(mat.get('E')) and mat['E'] > G:
            E = mat['E']; al = inp.get('alpha', 0.5); lam = al * L0 / D
            c1, c2 = E / (2 * (E - G)), 2 * pi ** 2 * (E - G) / (2 * G + E)
            v['L0_stable'] = pi * D / al * sqrt(2 * (E - G) / (2 * G + E))
            v['defl_cr'] = L0 * c1 * (1 - sqrt(1 - c2 / lam ** 2)) if lam ** 2 > c2 else math.inf
            v['n_buckle'] = v['defl_cr'] / v['defl']
    ty = inp['tauAllow'] if P(inp.get('tauAllow')) else mat['sy'] / sqrt(3) if P(mat.get('sy')) else None
    v['n_static'] = ty / v['tau_max'] if ty else None
    if mode != 'static':
        v['tau_a'], v['tau_m'] = tq((Pmax - Pmin) / 2), tq((Pmax + Pmin) / 2)
        mk = k_all(inp, d * 1e3); ssu = inp['Ssu'] if P(inp.get('Ssu')) else mat['su'] / sqrt(3) if P(mat.get('su')) else None
        def nf(N):
            if P(inp.get('Sse')): S = inp['Sse']
            else:
                s = S_star(fat, mat, N); S = None if s is None else mk * s / sqrt(3)
            return None if S is None or not ssu else 1 / (v['tau_a'] / S + v['tau_m'] / ssu)
        v['n_fatigue'] = nf(inp['N'])
        if v['n_fatigue'] is not None and not P(inp.get('Sse')): v['life'] = life(nf)
    return v

def py_bolt(inp, mat, fat):
    D, p, L, Ej, T, K = inp['D'], inp['p'], inp['L'], inp['Ej'], inp['T'], inp['K']
    u, rx, nl, Pmax, mode = inp.get('u', 0.25), inp.get('relax', 0.05), inp.get('nl', 0.5), inp['Pmax'], inp['mode']
    Pmin = load_range(inp, 'Pmax', 'Pmin')
    v = dict(At=pi * (D - 0.9743 * p) ** 2 / 4, A=pi * D * D / 4, P0=T / (K * D))
    v['P0max'] = (1 + u) * v['P0']; v['P0min'] = (1 - u) * v['P0'] - rx * ((1 - u) * v['P0'] / (1 + rx))     # Po,min = (1-u) T/KD - 0.05 Po,min
    if inp.get('config') == 'tapped': v['Kj'] = pi * Ej * D / log(5 * (2 * L + 0.5 * D) / (2 * L + 2.5 * D))
    else: v['Kj'] = pi * Ej * D / (2 * log(5 * (L + 0.5 * D) / (L + 2.5 * D)))
    v['vol'] = v['A'] * L; v['sig_pre'] = v['P0max'] / v['At']
    if not P(mat.get('E')): return v
    v['Kb'] = mat['E'] * v['A'] / L; v['phi'] = 1 / (1 + v['Kj'] / v['Kb'])
    v['dPb'] = nl * v['phi'] * Pmax; v['Pb'] = v['P0max'] + v['dPb']; v['P_sep'] = Pmax - v['dPb']; v['n_sep'] = v['P0min'] / v['P_sep']
    v['sig_b'] = v['Pb'] / v['At']
    if P(mat.get('sy')): v['n_static'] = (mat['sy'] * v['At'] - v['P0max']) / v['dPb']; v['pre_frac'] = v['sig_pre'] / mat['sy']
    if P(mat.get('su')): v['n_ult'] = (mat['su'] * v['At'] - v['P0max']) / v['dPb']
    if mode != 'static':
        v['sig_a'] = nl * v['phi'] * (Pmax - Pmin) / 2 / v['At']; v['sig_m'] = (v['P0'] + nl * v['phi'] * (Pmax + Pmin) / 2) / v['At']
        mk = k_all(inp, D * 1e3)
        def nf(N):
            S = S_star(fat, mat, N)
            if S is None or not P(mat.get('su')): return None
            return (mk * S / inp.get('Kf', 1)) * (1 - v['sig_m'] / mat['su']) / v['sig_a']
        v['n_fatigue'] = nf(inp['N'])
        if v['n_fatigue'] is not None: v['life'] = life(nf)
    return v

def lame(r, a, b, p1, p2):
    """constants A, B of sigma_r = A - B/r^2, sigma_t = A + B/r^2 from the boundary conditions"""
    Bc = (p1 - p2) / (1 / a ** 2 - 1 / b ** 2); Ac = Bc / a ** 2 - p1
    return Ac - Bc / r ** 2, Ac + Bc / r ** 2
def py_cylinder(inp, mat, fat):
    a, b, L, p1, p2, mode = inp['a'], inp['b'], inp['L'], inp['pi'], inp.get('po', 0), inp['mode']
    pmin = load_range(inp, 'pi', 'piMin'); closed = inp.get('closed', True)
    ax = lambda q1, q2: (q1 * pi * a * a - q2 * pi * b * b) / (pi * (b * b - a * a)) if closed else 0.0     # end force over the wall area
    def vm(r, q1, q2): sr, st = lame(r, a, b, q1, q2); return mises(sr, st, ax(q1, q2))
    sra, sta = lame(a, a, b, p1, p2); srb, stb = lame(b, a, b, p1, p2)
    v = dict(st_a=sta, st_b=stb, sr_a=sra, sr_b=srb, sz=ax(p1, p2), vm_a=vm(a, p1, p2), vm_b=vm(b, p1, p2))
    v['vm'] = max(v['vm_a'], v['vm_b'])
    v['tau_max'] = max((max(x) - min(x)) / 2 for x in ((sta, sra, v['sz']), (stb, srb, v['sz'])))
    v['thin'] = a / (b - a); v['vol'] = pi * (b * b - a * a) * L
    v['n_static'] = mat['sy'] / v['vm'] if P(mat.get('sy')) else None
    if mode != 'static':
        v['vm_alt'] = vm(a, (p1 - pmin) / 2, 0); v['vm_mean'] = vm(a, (p1 + pmin) / 2, p2)
        def nf(N):
            S = S_star(fat, mat, N)
            if S is None or not P(mat.get('su')): return None
            return 1 / (v['vm_alt'] * inp.get('Kf', 1) / (k_all(inp, None) * S) + v['vm_mean'] / mat['su'])
        v['n_fatigue'] = nf(inp['N'])
        if v['n_fatigue'] is not None: v['life'] = life(nf)
    return v
def py_fit(inp, mat, fat=None):
    A, R, C, Lf, dl, Es = inp.get('A', 0), inp['R'], inp['C'], inp['Lf'], inp['delta'], inp['Es']
    nus, nuh, mu = inp.get('nus', 0.3), inp.get('nuh', 0.3), inp.get('mu', 0.15)
    v = dict(vol=pi * (C * C - R * R) * Lf)
    if not P(mat.get('E')): return v
    # radial displacement per unit pressure of each part, u = r (sigma_t - nu sigma_r) / E in plane stress
    srh, sth = lame(R, R, C, 1.0, 0.0); uh = R * (sth - nuh * srh) / mat['E']
    if A > 0: srs, sts = lame(R, A, R, 0.0, 1.0)
    else: srs, sts = -1.0, -1.0
    us = R * (sts - nus * srs) / Es
    v['p'] = dl / (uh - us)
    v['st_hub'] = v['p'] * sth; v['vm_hub'] = mises(v['st_hub'], -v['p'], 0)
    v['st_shaft'] = v['p'] * lame(A, A, R, 0.0, 1.0)[1] if A > 0 else -v['p']
    v['F_cap'] = mu * v['p'] * 2 * pi * R * Lf; v['T_cap'] = v['F_cap'] * R
    v['n_static'] = mat['sy'] / v['vm_hub'] if P(mat.get('sy')) else None
    if P(inp.get('Treq')): v['n_slip'] = v['T_cap'] / inp['Treq']
    return v

def py_disk(inp, mat, fat):
    b, t, rpm, nu, shape, mode = inp['b'], inp['t'], inp['rpm'], inp.get('nu', 0.3), inp['shape'], inp['mode']
    a = 0.0 if shape == 'solid' else inp['a']
    w = rpm * pi / 30; x = a / b
    v = dict(w=w, vol=pi * (b * b - a * a) * t, tip=w * b)
    if not P(mat.get('rho')): return v
    rho = mat['rho']; m = rho * v['vol']
    if shape == 'rim': smax = rho * (w * b) ** 2
    elif shape == 'solid': smax = (3 + nu) / 8 * rho * w * w * b * b                       # centre of a solid disk
    else: smax = (3 + nu) / 8 * rho * w * w * (2 * b * b + a * a - (1 + 3 * nu) / (3 + nu) * a * a)   # hoop stress of the classical solution at r = a
    Ipolar = m * (a * a + b * b) / 2
    v.update(mass=m, sig_max=smax, KE=Ipolar * w * w / 2); v['e_mass'] = v['KE'] / m
    v['Ks'] = v['e_mass'] * rho / smax              # shape factor from its definition: energy per mass = Ks sigma / rho
    if P(mat.get('sy')):
        v['n_static'] = mat['sy'] / smax; v['e_limit'] = v['Ks'] * mat['sy'] / rho; v['rpm_yield'] = rpm * sqrt(v['n_static'])
    if mode != 'static':
        lo = 0.0 if mode == 'reversed' else smax * (inp['rpmMin'] / rpm) ** 2
        v['sig_a'], v['sig_m'] = (smax - lo) / 2, (smax + lo) / 2
        def nf(N):
            S = S_star(fat, mat, N)
            if S is None or not P(mat.get('su')): return None
            return 1 / (v['sig_a'] * inp.get('Kf', 1) / (k_all(inp, None) * S) + v['sig_m'] / mat['su'])
        v['n_fatigue'] = nf(inp['N'])
        if v['n_fatigue'] is not None: v['life'] = life(nf)
    return v

def py_column(inp, mat, fat=None):
    L, C, Pl, sec = inp['L'], inp.get('C', 1), inp['P'], inp['section']
    if sec == 'rect': lo, hi = sorted((inp['bw'], inp['h'])); A = lo * hi; I = hi * lo ** 3 / 12
    else:
        di = inp['di'] if sec == 'tube' else 0; A = pi * (inp['d'] ** 2 - di ** 2) / 4; I = pi * (inp['d'] ** 4 - di ** 4) / 64
    v = dict(A=A, I=I, rg=sqrt(I / A), Le=L / sqrt(C), vol=A * L, sig=Pl / A)
    v['slender'] = v['Le'] / v['rg']
    if not P(mat.get('E')): return v
    E = mat['E']; Pe = pi ** 2 * E * I / v['Le'] ** 2; v['F_euler'] = Pe / A
    if P(mat.get('sy')):
        Fco = mat['sy']; v['s_cr'] = sqrt(2 * pi ** 2 * E / Fco)
        if v['F_euler'] >= Fco / 2: v['F_col'] = Fco - Fco ** 2 / (4 * v['F_euler'])          # Johnson parabola written with the Euler stress
        else: v['F_col'] = v['F_euler']
        v['P_cr'] = v['F_col'] * A; v['n_static'] = v['P_cr'] / Pl; v['n_squash'] = Fco * A / Pl
    else: v['P_euler'] = Pe; v['n_euler'] = Pe / Pl
    return v

def py_gear(inp, mat, fat):
    m, N1, N2, F, T, Y, rpm, mode = inp['m'], inp['N1'], inp['N2'], inp['F'], inp['T'], inp['Y'], inp.get('rpm'), inp['mode']
    ph = radians(inp.get('phi', 20)); Kl = inp.get('Ka', 1) * inp.get('Ks', 1) * inp.get('Km', 1) / inp.get('Kv', 1)
    d1, d2 = m * N1, m * N2
    v = dict(rp1=d1 / 2, rp2=d2 / 2, rb1=d1 / 2 * cos(ph), rb2=d2 / 2 * cos(ph), ra1=d1 / 2 + m, ra2=d2 / 2 + m)
    v['Wt'] = 2 * T / d1; v['WN'] = T / v['rb1']
    centre = (d1 + d2) / 2
    v['Z'] = sqrt(v['ra1'] ** 2 - v['rb1'] ** 2) + sqrt(v['ra2'] ** 2 - v['rb2'] ** 2) - centre * sin(ph)
    v['pb'] = pi * m * cos(ph); v['mc'] = v['Z'] / v['pb']
    v['Sb'] = Kl * v['Wt'] / (F * m * Y); v['vol'] = pi * d1 ** 2 / 4 * F
    if P(rpm): v['vel'] = pi * d1 * rpm / 60; v['power'] = T * rpm * pi / 30
    v['n_static'] = mat['sy'] / v['Sb'] if P(mat.get('sy')) else None
    if P(mat.get('E')):
        E2 = inp['E2'] if P(inp.get('E2')) else mat['E']; nu = inp.get('nu', 0.3); nu2 = inp.get('nu2', nu)
        w = Kl * v['WN'] / F; D1, D2 = d1 * sin(ph), d2 * sin(ph)                     # AFFDL form with the cylinder diameters
        v['sigH'] = 0.7978845608 * sqrt(w * (D1 + D2) / (D1 * D2) / ((1 - nu ** 2) / mat['E'] + (1 - nu2 ** 2) / E2))
        if P(inp.get('sigHallow')): v['n_contact'] = (inp['sigHallow'] / v['sigH']) ** 2
    if P(inp.get('Sat')): v['n_at'] = (0.7 if mode == 'reversed' else 1.0) * inp['Sat'] / v['Sb']
    if mode != 'static':
        v['sig_a'], v['sig_m'] = (v['Sb'], 0.0) if mode == 'reversed' else (v['Sb'] / 2, v['Sb'] / 2)
        def nf(N):
            S = S_star(fat, mat, N)
            if S is None or not P(mat.get('su')): return None
            return 1 / (v['sig_a'] * inp.get('Kf', 1) / (k_all(inp, None) * S) + v['sig_m'] / mat['su'])
        v['n_fatigue'] = nf(inp['N'])
        if v['n_fatigue'] is not None: v['life'] = life(nf)
    if 1 < v['mc'] < 2:
        rb, Z, pb = v['rb1'] * 1e3, v['Z'] * 1e3, v['pb'] * 1e3
        v['sum_rho'] = (2 / (d1 * 1e3) + 2 / (d2 * 1e3)) / sin(ph)
        v['eps_c'] = (centre * 1e3 * sin(ph) - sqrt((v['ra2'] * 1e3) ** 2 - (v['rb2'] * 1e3) ** 2)) / rb
        v['eps_L'] = (Z - pb) / rb; v['eps_H'] = (2 * pb - Z) / rb
        v['l1'] = rb * v['eps_H'] * (v['eps_c'] + v['eps_L'] + v['eps_H'] / 2)
        v['T10'] = 6.44e9 * v['WN'] ** -4.3 * (F * 1e3) ** 3.9 * v['sum_rho'] ** -5.0 * v['l1'] ** -0.4
        v['G10'] = v['T10'] / N1 ** 0.4
        if P(rpm): v['T10_hr'] = v['T10'] * 1e6 / (rpm * 60); v['G10_hr'] = v['G10'] * 1e6 / (rpm * 60)
    return v

# ----------------------------------------------------------------------- bearings (docs/MACHINE_ELEMENTS.md sections 3.8, 3.9)
def weib(S, e):
    """life at survival S over the life at 90 %: both lives read off one straight line on Weibull paper, ln ln(1/S) = e ln(L / L_beta)"""
    return math.exp((log(-log(S)) - log(-log(0.9))) / e)
def py_rolling(inp, mat=None, fat=None):
    roller = inp['mode'] == 'roller'
    p = 10 / 3 if roller else 3.0
    e = inp['e'] if P(inp.get('e')) else (1.125 if roller else 10 / 9)
    X, Y, a23, S, nb = inp.get('X', 1), inp.get('Y', 0), inp.get('a23', 1), inp.get('rel', 0.9), inp.get('nb', 1)
    Peq = X * inp['Fr'] + Y * inp.get('Fa', 0); C, rpm = inp['C'], inp.get('rpm')
    v = dict(p=p, e=e, P=Peq, CP=C / Peq)
    v['L10'] = math.exp(p * log(C / Peq))
    Lbeta = a23 * v['L10'] / (-log(0.9)) ** (1 / e)            # characteristic life (63.2 % failed) of one bearing
    v['a1'] = weib(S, e)
    v['Lna'] = Lbeta * (-log(S)) ** (1 / e)
    v['L50'] = Lbeta * log(2) ** (1 / e)
    # nb bearings in series: S_sys(L) = exp(-nb (L / Lbeta)^e)  ->  L at S_sys = S
    v['Lsys'] = Lbeta * (-log(S) / nb) ** (1 / e)
    if P(rpm):
        rev_per_h = rpm * 60
        for k in ('L10', 'Lna', 'L50', 'Lsys'): v[k + '_h'] = v[k] * 1e6 / rev_per_h
        if P(inp.get('Lreq')):
            v['L_req'] = inp['Lreq'] * rev_per_h / 1e6
            # C such that the set of nb bearings survives L_req with probability S: L10 needed, then the load-life law inverted
            L10_need = v['L_req'] / (a23 * (-log(S) / nb / -log(0.9)) ** (1 / e))
            v['C_req'] = Peq * L10_need ** (1 / p)
            v['n_load'] = C / v['C_req']; v['n_life'] = v['Lsys_h'] / inp['Lreq']
            v['rel_at'] = math.exp(-nb * (v['L_req'] / Lbeta) ** e)
    v['P0'] = inp['P0'] if P(inp.get('P0')) else Peq
    v['s0'] = inp['C0'] / v['P0'] if P(inp.get('C0')) else None
    return v

def root_dec(f, x, lo=1e-12, hi=1 - 1e-12):
    """n in (0, 1) with f(n) = x for a decreasing f, by the Illinois false-position method on log f (not the bisection of the JavaScript)"""
    g = lambda n: log(f(n)) - log(x)
    a, b, ga, gb = lo, hi, g(lo), g(hi)
    for _ in range(400):
        c = b - gb * (b - a) / (gb - ga); gc = g(c)
        if gc * gb < 0: a, ga = b, gb
        else: ga *= 0.5
        b, gb = c, gc
        if abs(gc) < 1e-15 or abs(b - a) < 1e-16: break
    return b
def ocvirk_load(n, mu, U, l, cr):
    """load components along and normal to the line of centres, NACA Report 1157 eqs. 15, 15a"""
    return mu * U * l ** 3 / cr ** 2 * n ** 2 / (1 - n * n) ** 2, mu * U * l ** 3 / (4 * cr ** 2) * pi * n / (1 - n * n) ** 1.5
def py_journal(inp, mat=None, fat=None):
    d, l, cd, mu, W = inp['d'], inp['l'], inp['cd'], inp['mu'], inp['W']
    N = inp['rpm'] / 60; r, cr = d / 2, cd / 2; U = 2 * pi * r * N
    v = dict(U=U, p=W / (l * d), ld=l / d)
    v['S'] = (r / cr) ** 2 * mu * N / v['p']
    v['Cn'] = v['S'] * (l / d) ** 2
    # eccentricity from the dimensional load balance |P(n)| = W; the resultant falls with n once divided through, so solve W / P(n) = 1
    n = root_dec(lambda x: W / math.hypot(*ocvirk_load(x, mu, U, l, cr)), 1.0)
    Px, Py = ocvirk_load(n, mu, U, l, cr)
    v['n'] = n; v['phi'] = math.atan2(Py, Px)
    v['hmin'] = cr - n * cr
    # peak pressure on the centre line, eq. 13 at z = 0: p = (3 mu U l² / (4 r cr²)) n sin(t) / (1 + n cos(t))³; its maximum from 2 n c² - c - 3 n = 0
    c = (1 - sqrt(1 + 24 * n * n)) / (4 * n); t = math.acos(c)
    v['pmax'] = 3 * mu * U * l * l / (4 * r * cr * cr) * n * sqrt(1 - c * c) / (1 + n * c) ** 3
    v['k'] = v['pmax'] / v['p']; v['alpha'] = t - (pi - v['phi'])
    v['F0'] = mu * U / cr * (2 * pi * r * l)                    # Petroff: shear stress mu U / c on the whole journal surface
    v['F'] = mu * U * l * r / cr * 2 * pi / sqrt(1 - n * n)     # eq. 19
    v['fr'] = v['F'] / v['F0']; v['f0'] = v['F0'] / W; v['f'] = v['F'] / W
    v['fv'] = v['f'] * (d / cd) * (l / d) ** 2
    v['T'] = v['F'] * r; v['power'] = v['T'] * 2 * pi * N; v['power0'] = v['F0'] * r * 2 * pi * N
    v['Qr'] = U * cr * n * l                                     # eq. 23, first form
    v['n_long'] = root_dec(lambda x: (2 + x * x) * sqrt(1 - x * x) / (12 * pi * pi * x), v['S'])
    v['hmin_long'] = cr * (1 - v['n_long'])
    v['pV'] = v['p'] * U
    v['n_film'] = v['hmin'] / inp['hreq'] if P(inp.get('hreq')) else None
    v['n_p'] = inp['pAllow'] / v['p'] if P(inp.get('pAllow')) else None
    v['n_pv'] = inp['pvAllow'] / v['pV'] if P(inp.get('pvAllow')) else None
    return v
def simpson(f, a, b, m=20000):
    h = (b - a) / m
    return h / 3 * (f(a) + f(b) + 4 * sum(f(a + (2 * i - 1) * h) for i in range(1, m // 2 + 1)) + 2 * sum(f(a + 2 * i * h) for i in range(1, m // 2)))

PY = dict(shaft=py_shaft, spring=py_spring, bolt=py_bolt, cylinder=py_cylinder, shrinkFit=py_fit, disk=py_disk, column=py_column, gear=py_gear, rolling=py_rolling, journal=py_journal)

# ======================================================================= A. worked examples (corrected values)
def worked(module=JS):
    out = []          # (name, value, expected, rel tol)
    def add(n, got, want, tol): out.append((n, got, want, tol))
    IN, PSI, LB, LBIN = 0.0254, 6894.757, 4.4482216, 175.12677
    Q = []            # JS calls, answered in order
    def js(fn, *args): Q.append(dict(fn=fn, args=list(args))); return len(Q) - 1
    # --- 1 shaft, NASA RP-1123 application example pp. 18-19
    q1 = js('meanCorrectedLimit', 323e6, 0.055, 3000, 0, 634e6, 724e6)
    q2 = js('snExponent', 1227e6, 125e6)
    bx = log10(1227 / 125) / 6          # the page prints b = 0.165 and 1/b = 6.05; the unrounded b = 0.16532 agrees with both
    q3 = js('minerDiameter', 2.0, 125e6, bx, [[0.015, 2000], [0.035, 1500], [0.05, 1000]])
    q4 = js('minerDiameter', 2.0, 125e6, bx, [[0.015, 2000]])
    steel = dict(sy=634e6, su=724e6, E=207e9, G=79.3e9, rho=7850)
    # eq. 17 test case: Mr = 2000, Tm = 3000, sigma_f = 125 MPa (entered through ka with a specimen strength of 0.5 su), FS = 2 -> 69.55 mm
    ka = 125e6 / (0.5 * 724e6)
    inp17 = dict(d=0.06955, L=1, mode='reversed', M=2000, T=3000, FS=2, N=1e7, crit='elliptic', ka=ka, kd=1 / k_size(69.55))
    q5 = js('shaft', inp17, steel, dict(kind='steel'))
    qk = [js('reliabilityFactor', R) for R in (0.90, 0.95, 0.99, 0.999, 0.9999)]
    qs = js('sizeFactor', 50)
    # --- 2 spring (derived test case of the dossier, inch-pound)
    spm = dict(G=11.5e6 * PSI, E=30e6 * PSI, sy=None, su=None, rho=None)
    q6 = js('spring', dict(d=0.125 * IN, D=1.0 * IN, Na=10, L0=6 * IN, Pmax=100 * LB, mode='static', factor='wahl'), spm, None)
    q7, q8 = js('wahl', 6), js('bergstrasser', 6)
    stl = dict(G=79.3e9, E=207e9)
    qb = [js('spring', dict(d=0.01, D=0.1, Na=10, L0=LD * 0.1, Pmax=1, mode='static', alpha=al), stl, None) for al, LD in ((0.5, 7), (0.5, 10), (0.707, 10))]
    # --- 3 bolted joint, NASA TM-106943 Table I (A-286, Fty 85 ksi; hand torque u = 25 %, relaxation 5 %)
    rows = (('#10-32', .190, 32, .0200, 1105, 789, 1381), ('1/4-28', .25, 28, .0364, 2011, 1436, 2514), ('3/8-24', .375, 24, .0878, 4851, 3465, 6064), ('1/2-20', .5, 20, .1599, 8835, 6311, 11043), ('3/4-16', .75, 16, .373, 20608, 14720, 25760))
    a286 = dict(E=29.1e6 * PSI, sy=85e3 * PSI, su=130e3 * PSI, rho=7944)
    qt = []
    for name, D_, tpi, At, TKD, Pmn, Pmx in rows:
        at = pi / 4 * (D_ - 0.9743 / tpi) ** 2; t_kd = 0.65 * 85000 * at            # eq. 3: T/KD = 0.65 Fty At
        qt.append(js('bolt', dict(D=D_ * IN, p=IN / tpi, L=IN, Ej=10e6 * PSI, T=t_kd * LB * 0.2 * D_ * IN, K=0.2, u=0.25, relax=0.05, nl=0.5, Pmax=1000 * LB, mode='static'), a286, None))
    q9 = js('bolt', dict(D=0.25 * IN, p=IN / 28, L=IN, Ej=10e6 * PSI, T=10, K=0.2, nl=0.5, Pmax=1000 * LB, mode='static'), dict(E=29e6 * PSI, sy=85e3 * PSI, su=130e3 * PSI), None)
    # --- 4 thick cylinder, AFFDL 8.4.1.3 (corrected: 18 000 psi, not the printed 22 500) and shrink fit
    q10 = js('cylinder', dict(a=10 * IN, b=15 * IN, L=1, pi=1e4 * PSI, po=0, closed=False, mode='static'), dict(sy=None), None)
    q11, q12 = js('lameR', 10, 10, 15, 1e4, 15), js('lameR', 15, 10, 15, 1e4, 15)
    q13 = js('shrinkFit', dict(A=0, R=1 * IN, C=2 * IN, Lf=IN, delta=0.001 * IN, Es=30e6 * PSI, nus=0.3, nuh=0.3), dict(E=30e6 * PSI))
    # --- 5 rotating disk, NASA TN D-8185 Table 2
    qd = [js('diskKs', sh, x, 0.3) for sh, x in (('pierced', .92), ('pierced', .58), ('pierced', .001), ('rim', .92), ('rim', .58), ('solid', 0))]
    # --- 6 column, AFFDL 2.3.1 (derived test case) and the CORRECTED sample 2.3.1.6: L'/rho = 202, Pcr = 7250 lb
    qc = [js('columnStress', s, 30e6, 60e3) for s in (99.3459, 50, 150)]
    Lp, rg = 40 / sqrt(1.88), sqrt((2 * 0.5 ** 3 / 12) / 1.0)
    q14 = js('column', dict(section='rect', bw=2 * IN, h=0.5 * IN, L=40 * IN, C=1.88, P=LB), dict(E=30e6 * PSI, sy=None))
    # --- 7 spur gear, NASA RP-1152 example pp. 35-37 (the printed solution is for AISI 9310, without the factor 3 of the problem statement)
    g = dict(m=3.18e-3, N1=28, N2=28, phi=20, F=9.52e-3, T=142.3, Y=0.35, rpm=10000, mode='static')
    q15 = js('gear', g, dict(E=207e9, sy=None), None)
    q16 = js('weibullLife', 1045, 0.99)
    qm = js('meshGeometry', 44.5, 44.5, 41.8, 41.8, 47.6, 47.6, 28, radians(20))    # the page's own rounded radii (it prints r_a = 47.6 for 44.5 + 3.18)
    qp = js('pittingT10', 3400, 9.52, 0.1314, 1.333)
    # NASA TP-2513 test gear: 5800 N/cm on a 0.64 cm face, pitch diameter 8.890 cm -> 1.71 GPa
    g2 = dict(m=88.9e-3 / 28, N1=28, N2=28, phi=20, F=6.4e-3, T=5800e2 * 6.4e-3 * 44.45e-3, Y=0.35, mode='static', nu=0.30)
    q17 = js('gear', g2, dict(E=207e9), None)
    q18 = js('hertzCylinders', 30, 0.5, 0.25, 30e6, 0.3, 30e6, 0.3)             # AFFDL 11.6: D1 = 1, D2 = 0.5 in, 30 lb/in -> 30 800 psi
    # fatigue curves: strengths at 1e7 cycles, R = -1 (dossier 8.3)
    qf = [js('snSmax', CURVE[f]['eqs'][0], 1e7, -1) for f in ('2.3.1.3.8(a)', '3.2.3.1.8(a)', '3.7.6.1.8(a)')]
    q19, q20 = js('steelReversed', 724e6, 1e7), js('steelReversed', 1600e6, 1e7)
    # --- 8 rolling bearing, NASA/TP-2013-215305 (Zaretsky): hours at 10 000 rpm (p. 18), Table XII (p. 39), strict series (p. 41, Table XII), load-life exponent (p. 43)
    HRS = ((20.5, 34.2), (53, 88.3), (183.3, 305.5))
    qh = [js('lifeHours', L, 10000) for L, _ in HRS]
    T12 = ((20890, 111476, 1.125), (21312, 113728, 1.125), (26459, 141194, 1.125), (312881, 1669635, 1.125), (68194, 363905, 1.125), (33065, 180484, 1.11), (844, 4503, 1.125), (774, 4132, 1.125))
    qw = [js('weibullFactor', 0.5, e) for _, _, e in T12]
    qser = js('seriesLife', 3529, 5, 1.125)
    qpl = [js('bearingL10', 5.27, 1, pp) for pp in (4, 5, 5.2)]
    rb = dict(Fr=8900.0, Fa=1500.0, X=0.56, Y=1.6, C=60e3, C0=40e3, rpm=3820, rel=0.99, nb=2, a23=1.5, mode='ball')
    qrb = js('rolling', dict(rb, Lreq=1.0))
    # --- 9 journal bearing, NACA Report 1157 (DuBois and Ocvirk): model 2 (p. 19, 20) and the four McKee tests (table, p. 20)
    REYN = PSI                                              # 1 reyn = 1 lbf s / in2
    jm2 = dict(d=1.625 * IN, l=1.625 * IN, cd=0.0020 * IN, mu=2.42e-6 * REYN, rpm=5000, W=2200 * LB)
    qj = js('journal', jm2)
    MCK = ((0.0815, 0.555, 50, 18.5, 3.00), (0.0785, 0.561, 49, 18.5, 3.00), (0.0300, 0.713, 37, 15, 3.83), (0.0352, 0.688, 39, 16, 3.63))
    qmk = [js('shortBearing', c) for c, *_ in MCK]
    qcn, qsl = js('ocvirkCn', 0.415), js('sommerfeldLong', 0.106)
    A = [r.get('ok') for r in node(Q, module)]

    def both(name, js_val, py_val, want, tol):
        add('JS  ' + name, js_val, want, tol)
        if py_val is not None: add('PY  ' + name, py_val, want, tol)
    both('shaft eq.28 sigma*_f,m [Pa]', A[q1], 323e6 * (sqrt(1 - (16 * sqrt(3) / pi) ** 2 * (3000 / (0.055 ** 3 * 634e6)) ** 2)), 313e6, 0.005)
    both('shaft S-N exponent b', A[q2], log10(1227 / 125) / 6, 0.165, 0.005)
    both('shaft Miner d [m]', A[q3], (32 * 2 / (pi * 125e6) * (0.015 * 2000 ** 6.05 + 0.035 * 1500 ** 6.05 + 0.05 * 1000 ** 6.05) ** .165) ** (1 / 3), 0.056, 0.01)
    both('shaft d, peak load only [m]', A[q4], (32 * 2 / (pi * 125e6) * (0.015 * 2000 ** 6.05) ** .165) ** (1 / 3), 0.054, 0.015)   # printed to two figures; with the unrounded exponent the value is 0.0546
    p17 = py_shaft(inp17, steel, dict(kind='steel'))
    both('shaft eq.17: FoS at d = 69.55 mm is 2', A[q5]['n_elliptic'], p17['n_elliptic'], 2.0, 0.001)
    both('shaft eq.17: required d [m]', A[q5]['d_req_fatigue'], None, 0.06955, 0.001)
    both('shaft eq.17 = eq.18 for reversed bending + steady torque', A[q5]['n_goodman'], p17['n_goodman'], A[q5]['n_elliptic'], 1e-9)
    for qq, R, k8 in zip(qk, (0.90, 0.95, 0.99, 0.999, 0.9999), (.897, .868, .814, .753, .702)): both(f'reliability factor {R}', A[qq], k_rel(R), k8, 0.004)
    both('reliability 99.9 %, sd 5 % (Table III misprints .864)', 1 - 0.05 * (1 - A[qk[3]]) / 0.08, 1 - 0.05 * ND.inv_cdf(0.999), 0.845, 0.002)
    both('size factor d = 50 mm', A[qs], k_size(50), 0.88, 0.01)
    ps = py_spring(dict(d=0.125 * IN, D=1.0 * IN, Na=10, L0=6 * IN, Pmax=100 * LB, mode='static', factor='wahl'), spm, None)
    for key, want, un, tol in (('tau_unc', 130380, PSI, 1e-4), ('K', 1.1840, 1, 1e-4), ('tau_max', 154372, PSI, 1e-4), ('defl', 2.8494, IN, 1e-4), ('rate', 35.10, LBIN, 5e-4), ('C', 8, 1, 1e-9)):
        both(f'spring {key}', A[q6][key] / un, ps[key] / un, want, tol)
    both('Wahl C = 6', A[q7], (4 * 6 - 1) / (4 * 6 - 4) + 0.615 / 6, 1.2525, 1e-4); both('Bergstrasser C = 6', A[q8], 26 / 21, 1.2381, 1e-4)
    for qq, (al, LD), want in zip(qb, ((0.5, 7), (0.5, 10), (0.707, 10)), (None, 0.12, None)):
        pb_ = py_spring(dict(d=0.01, D=0.1, Na=10, L0=LD * 0.1, Pmax=1, mode='static', alpha=al), stl, None)
        both(f'spring buckling y_cr/L0 alpha={al} L0/D={LD} (JS = PY)', A[qq]['defl_cr'] / (LD * 0.1), None, pb_['defl_cr'] / (LD * 0.1), 1e-9)
        if want: both(f'spring buckling alpha={al} L0/D={LD}', A[qq]['defl_cr'] / (LD * 0.1), pb_['defl_cr'] / (LD * 0.1), want, 0.02)
    both('spring absolute stability L0/D (alpha 0.5)', A[qb[0]]['L0_stable'] / 0.1, None, 5.25, 0.002)
    for qq, (name, D_, tpi, At, TKD, Pmn, Pmx) in zip(qt, rows):
        r = A[qq]; pyb = py_bolt(dict(D=D_ * IN, p=IN / tpi, L=IN, Ej=10e6 * PSI, T=0.65 * 85000 * pi / 4 * (D_ - 0.9743 / tpi) ** 2 * LB * 0.2 * D_ * IN, K=0.2, Pmax=1000 * LB, mode='static'), a286, None)
        both(f'bolt {name} At [in2]', r['At'] / IN ** 2, pyb['At'] / IN ** 2, At, 0.005); both(f'bolt {name} T/KD [lb]', r['P0'] / LB, pyb['P0'] / LB, TKD, 0.003)
        both(f'bolt {name} Po,min', r['P0min'] / LB, pyb['P0min'] / LB, Pmn, 0.003); both(f'bolt {name} Po,max', r['P0max'] / LB, pyb['P0max'] / LB, Pmx, 0.003)
        both(f'bolt {name} preload = 0.65 x 1.25 of yield', r['pre_frac'], pyb['pre_frac'], 0.8125, 1e-6)
    p9 = py_bolt(dict(D=0.25 * IN, p=IN / 28, L=IN, Ej=10e6 * PSI, T=10, K=0.2, nl=0.5, Pmax=1000 * LB, mode='static'), dict(E=29e6 * PSI, sy=85e3 * PSI, su=130e3 * PSI), None)
    for key, want, un, tol in (('Kb', 1.424e6, LBIN, 5e-4), ('Kj', 3.163e6, LBIN, 5e-4), ('phi', 0.3104, 1, 5e-4), ('dPb', 155.2, LB, 5e-4), ('P_sep', 844.8, LB, 5e-4)):
        both(f'bolt stiffness case {key}', A[q9][key] / un, p9[key] / un, want, tol)
    pc = py_cylinder(dict(a=10 * IN, b=15 * IN, L=1, pi=1e4 * PSI, po=0, closed=False, mode='static'), dict(sy=None), None)
    for key, want in (('tau_max', 18000), ('st_a', 26000), ('st_b', 16000), ('sr_a', -10000)): both(f'cylinder AFFDL 8.4.1.3 {key} [psi] (page prints 22 500 for tau_max)', A[q10][key] / PSI, pc[key] / PSI, want, 1e-9)
    both('Lame sr(a) = -pi', A[q11], lame(10, 10, 15, 1e4, 15)[0], -1e4, 1e-9); both('Lame sr(b) = -po', A[q12], lame(15, 10, 15, 1e4, 15)[0], -15, 1e-9)
    pf = py_fit(dict(A=0, R=1 * IN, C=2 * IN, Lf=IN, delta=0.001 * IN, Es=30e6 * PSI), dict(E=30e6 * PSI))
    both('shrink fit p [psi]', A[q13]['p'] / PSI, pf['p'] / PSI, 11250, 1e-9); both('shrink fit hub hoop [psi]', A[q13]['st_hub'] / PSI, pf['st_hub'] / PSI, 18750, 1e-9)
    both('shrink fit: same-material closed form', A[q13]['p'] / PSI, 30e6 * 0.001 * (4 - 1) / (2 * 1 * 4), 11250, 1e-9)
    mt = dict(rho=7800, sy=1e9, su=1.2e9)
    for qq, (sh, x), want in zip(qd, (('pierced', .92), ('pierced', .58), ('pierced', .001), ('rim', .92), ('rim', .58), ('solid', 0)), (0.47, 0.38, 0.30, 0.46, 0.33, 0.6061)):
        pk = py_disk(dict(b=1.0, a=x, t=0.01, rpm=100, nu=0.3, shape=sh, mode='static'), mt, None)['Ks']
        both(f'disk Ks {sh} a/b={x}', A[qq], pk, want, 0.02)
    for qq, s, want in zip(qc, (99.3459, 50, 150), (30000, 52401, 13159)):
        pe = pi ** 2 * 30e6 / s ** 2; pj = 60e3 - 60e3 ** 2 / (4 * pe)
        both(f"column E=30e6 Fco=60 ksi at L'/rho={s}", A[qq], pj if pe >= 30e3 else pe, want, 1e-4)
    pcol = py_column(dict(section='rect', bw=2 * IN, h=0.5 * IN, L=40 * IN, C=1.88, P=LB), dict(E=30e6 * PSI, sy=None))
    both("column AFFDL 2.3.1.6 corrected L'/rho (page prints 212)", A[q14]['slender'], pcol['slender'], 202, 0.003)
    both('column AFFDL 2.3.1.6 corrected Pcr [lb] (page prints 13 100)', A[q14]['P_euler'] / LB, pcol['P_euler'] / LB, 7250, 0.003)
    both("column AFFDL 2.3.1.6 L' [in]", A[q14]['Le'] / IN, pcol['Le'] / IN, 29.2, 0.003); both('column AFFDL 2.3.1.6 rho [in]', A[q14]['rg'] / IN, pcol['rg'] / IN, 0.144, 0.005)
    pg = py_gear(g, dict(E=207e9, sy=None), None)
    for key, want, un, tol in (('rp1', 44.5, 1e-3, .002), ('rb1', 41.8, 1e-3, .002), ('WN', 3400, 1, .003), ('ra1', 47.6, 1e-3, .003), ('pb', 9.38, 1e-3, .002), ('sum_rho', 0.1314, 1, .002)):
        both(f'gear RP-1152 example {key}', A[q15][key] / un, pg[key] / un, want, tol)
    # the page rounds r_a down to 47.6 mm (44.5 + 3.18 = 47.68); carried through, that moves Z by 1.8 % and the life by 3 %. The chain is therefore
    # checked twice: exactly, from the page's own rounded radii, and end to end from module and tooth number within the rounding of the page
    mz = 2 * sqrt(47.6 ** 2 - 41.8 ** 2) - 2 * 44.5 * sin(radians(20)); mpb = 2 * pi * 41.8 / 28
    for key, pyv, want, tol in (('Z', mz, 15.10, .003), ('pb', mpb, 9.38, .002), ('mc', mz / mpb, 1.61, .003), ('eps_c', (89 * sin(radians(20)) - sqrt(47.6 ** 2 - 41.8 ** 2)) / 41.8, 0.1835, .01),
                                ('eps_L', (mz - mpb) / 41.8, 0.1368, .004), ('eps_H', (2 * mpb - mz) / 41.8, 0.0876, .004), ('l1', 41.8 * ((2 * mpb - mz) / 41.8) * ((89 * sin(radians(20)) - sqrt(47.6 ** 2 - 41.8 ** 2)) / 41.8 + (mz - mpb) / 41.8 + (2 * mpb - mz) / 41.8 / 2), 1.333, .004)):
        both(f'gear RP-1152 example, page radii: {key}', A[qm][key], pyv, want, tol)
    both('gear RP-1152 eq. 68 with the page values: T10 [million cycles]', A[qp], 6.44e9 * 3400 ** -4.3 * 9.52 ** 3.9 * 0.1314 ** -5.0 * 1.333 ** -0.4, 627, 0.005)
    for key, want, tol in (('Z', 15.10e-3, .02), ('mc', 1.61, .02), ('T10', 627, .035), ('T10_hr', 1045, .035)):
        both(f'gear RP-1152 example end to end (page rounding) {key}', A[q15][key], pg[key], want, tol)
    both('gear T1 at 99 % [hr]', A[q16], (log(1 / 0.99) / log(1 / 0.90)) ** (1 / 2.5) * 1045, 408, 0.005)
    both('gear TP-2513 pitch-line Hertz stress [Pa]', A[q17]['sigH'], py_gear(g2, dict(E=207e9), None)['sigH'], 1.71e9, 0.01)
    both('AFFDL 11.6 parallel cylinders [psi]', A[q18], 0.798 * sqrt(30 * 1.5 / 0.5 / (2 * (1 - 0.09) / 30e6)), 30800, 0.005)
    both('Lewis, TP-2513 load, Y = 0.35 [MPa]', A[q17]['Sb'] / 1e6, py_gear(g2, dict(E=207e9), None)['Sb'] / 1e6, 522, 0.002)
    for qq, f, want in zip(qf, ('2.3.1.3.8(a)', '3.2.3.1.8(a)', '3.7.6.1.8(a)'), (47.4, 23.2, 24.7)):
        both(f'S/N {f} Smax at 1e7, R=-1 [ksi]', A[qq], sn_strength_reversed(CURVE[f], 1e7) / KSI, want, 0.003)
    both('steel rule 724 MPa', A[q19], steel_strength(724e6, 1e7), 362e6, 1e-9); both('steel rule cap above 1400 MPa', A[q20], steel_strength(1600e6, 1e7), 700e6, 1e-9)
    # --- 8 rolling bearing
    for qq, (L, hr) in zip(qh, HRS): both(f'bearing: {L} million rev at 10 000 rpm [h]', A[qq], L * 1e6 / 10000 / 60, hr, 0.002)
    for qq, (l10, l50, e) in zip(qw, T12):
        both(f'bearing Table XII: L50 from L10 = {l10} h, slope {e}', A[qq] * l10, weib(0.5, e) * l10, l50, 0.001)
    both('bearing: five planet bearings of 3529 h in strict series [h] (the text of p. 41 prints 774, the table 844)', A[qser], py_rolling(dict(Fr=1, C=3529 ** (1 / 3), mode='ball', e=1.125, nb=5))['Lsys'], 844, 0.001)
    for qq, pp, want, tol in zip(qpl, (4, 5, 5.2), (774, 4065, 5627), (0.005, 0.001, 0.01)):     # C/P is printed as 5.27 (three figures), so 774 and 5627 hold to rounding
        both(f'bearing: (C/P)^p with C/P = 5.27, p = {pp} [h]', A[qq], py_rolling(dict(Fr=1.0, C=5.27, mode='ball'))['L10'] ** (pp / 3), want, tol)
    r1 = A[qrb]; pr = py_rolling(dict(rb, Lreq=1.0))
    both('bearing: equivalent load X Fr + Y Fa [N]', r1['P'], pr['P'], 0.56 * 8900 + 1.6 * 1500, 1e-12)
    # derived identities: at a required life equal to the computed one, the required C is the C entered and the reliability is the one asked for
    r2 = node([dict(fn='rolling', args=[dict(rb, Lreq=r1['Lsys_h'])])], module)[0]['ok']; p2 = py_rolling(dict(rb, Lreq=pr['Lsys_h']))
    both('bearing: required C at the computed life equals C', r2['n_load'], p2['n_load'], 1.0, 1e-9)
    both('bearing: reliability at the computed life is the chosen one', r2['rel_at'], p2['rel_at'], 0.99, 1e-9)
    both('bearing: static safety C0/P0', r1['s0'], pr['s0'], 40e3 / (0.56 * 8900 + 1.6 * 1500), 1e-12)
    # --- 9 journal bearing
    j = A[qj]; pj = py_journal(jm2)
    for key, want, un, tol in (('p', 833, PSI, 0.002), ('S', 0.159, 1, 0.006), ('Cn', 0.159, 1, 0.006), ('n', 0.415, 1, 0.005), ('phi', 60, pi / 180, 0.01), ('alpha', 19.5, pi / 180, 0.02), ('k', 2.50, 1, 0.01), ('n_long', 0.106, 1, 0.005)):
        both(f'journal NACA 1157 model 2: {key}', j[key] / un, pj[key] / un, want, tol)
    both('journal: Petroff, f0 (d/cd) = 2 pi^2 S', j['f0'] * 1.625 / 0.0020, pj['f0'] * 1.625 / 0.0020, 2 * pi * pi * pj['S'], 1e-9)
    both('journal: friction variable = Cn 2 pi^2 / sqrt(1 - n^2) (eq. 20)', j['fv'], pj['fv'], pj['Cn'] * 2 * pi * pi / sqrt(1 - pj['n'] ** 2), 1e-9)
    both('journal: power = torque x angular speed', j['power'], pj['power'], j['T'] * 2 * pi * 5000 / 60, 1e-9)
    for qq, (cn, n_, ph, al, k_) in zip(qmk, MCK):          # the analytical columns were read off the report's charts: two to three figures
        sb = A[qq]; nn = root_dec(lambda x: (1 - x * x) ** 2 / (pi * x * sqrt(pi * pi * (1 - x * x) + 16 * x * x)), cn)
        both(f'journal McKee Cn = {cn}: n', sb['n'], nn, n_, 0.008)
        both(f'journal McKee Cn = {cn}: attitude angle [deg]', math.degrees(sb['phi']), math.degrees(math.atan(pi * sqrt(1 - nn * nn) / (4 * nn))), ph, 0.025)
        both(f'journal McKee Cn = {cn}: peak-pressure angle [deg]', math.degrees(sb['alpha']), None, al, 0.035)
        both(f'journal McKee Cn = {cn}: peak-pressure ratio', sb['k'], None, k_, 0.025)
    both('journal eq. 17 at n = 0.415', A[qcn], 1 / (4 * pi * math.hypot(0.415 ** 2 / (1 - 0.415 ** 2) ** 2, pi * 0.415 / (4 * (1 - 0.415 ** 2) ** 1.5))), 0.159, 0.003)
    both('journal eq. 32 at n = 0.106', A[qsl], (2 + 0.106 ** 2) * sqrt(1 - 0.106 ** 2) / (12 * pi * pi * 0.106), 0.159, 0.006)
    # closed forms against direct numerical integration of the report's integrals (eqs. 14, 14a, 19), Python only
    for n_ in (0.2, 0.415, 0.8):
        ix = simpson(lambda t: n_ * math.sin(t) * math.cos(t) / (1 + n_ * math.cos(t)) ** 3, 0, pi); iy = simpson(lambda t: n_ * math.sin(t) ** 2 / (1 + n_ * math.cos(t)) ** 3, 0, pi)
        add(f'PY  journal integral eq. 14 -> 15, n = {n_}', -ix / 2, n_ ** 2 / (1 - n_ ** 2) ** 2, 1e-8); add(f'PY  journal integral eq. 14a -> 15a, n = {n_}', iy / 2, pi * n_ / (4 * (1 - n_ ** 2) ** 1.5), 1e-8)
        add(f'PY  journal integral eq. 19, n = {n_}', simpson(lambda t: 1 / (1 + n_ * math.cos(t)), 0, 2 * pi), 2 * pi / sqrt(1 - n_ ** 2), 1e-8)
    return out

# ======================================================================= B. shared vectors
def vectors(seed=20261228, n=40):
    rnd = random.Random(seed); U = rnd.uniform; ch = rnd.choice
    mats = [dict(sy=634e6, su=724e6, E=207e9, G=79.3e9, rho=7850), dict(sy=1500e6, su=1700e6, E=200e9, G=77e9, rho=7800), dict(sy=450e6, su=520e6, E=72e9, G=27e9, rho=2800),
            dict(sy=900e6, su=980e6, E=114e9, G=None, rho=4430), dict(sy=None, su=None, E=380e9, G=None, rho=3950)]
    fats = [dict(kind='steel'), dict(kind='sn', curve=CURVE['3.7.6.1.8(a)']), dict(kind='sn', curve=CURVE['2.3.1.2.8(a)']), dict(kind='sn', curve=CURVE['4.2.1.4.8(a)']),
            dict(kind='sn', curve=CURVE['3.7.8.1.8(a)']), dict(kind='sn', curve=CURVE['5.4.1.1.8(a)']), dict(kind='sn', curve=CURVE['2.6.4.1.8(a)']), None]
    V = []
    def common(): return dict(mode=ch(['static', 'reversed', 'general']), FS=U(1.2, 3), N=10 ** U(3.5, 8.5), ka=U(0.6, 1), rel=ch([0.5, 0.9, 0.99, 0.999]), kd=U(0.8, 1), kmisc=U(0.5, 1), Kf=U(1, 3))
    for _ in range(n):
        d = 10 ** U(-2.4, -0.7)
        V.append(('shaft', dict(common(), d=d, di=ch([0, 0, d * U(0.2, 0.8)]), L=U(0.1, 2), M=U(10, 3000), T=U(10, 3000), F=ch([0, U(0, 5e4)]), Mm=U(0, 1500), Ma=U(1, 1500), Tm=U(0, 1500), Ta=U(0, 800),
                               Kt=U(1, 3), Kts=U(1, 2.5), rNotch=ch([None, U(2e-4, 5e-3)]), sqrtA=U(0, 0.02), crit=ch(['goodman', 'elliptic']))))
        dw = U(1e-3, 8e-3); Dm = dw * U(4, 12); Na = U(3, 15)
        V.append(('spring', dict(common(), d=dw, D=Dm, Na=Na, nEnd=ch([0, 1, 2]), L0=(Na + 2) * dw * U(1.5, 4), Pmax=U(20, 800), Pmin=U(0, 20), factor=ch(['wahl', 'berg']), alpha=ch([0.5, 0.707, 1, 2]),
                                tauAllow=ch([None, U(3e8, 9e8)]), Sse=ch([None, None, U(1e8, 4e8)]), Ssu=ch([None, U(6e8, 1e9)]))))
        Db = U(4e-3, 30e-3)
        V.append(('bolt', dict(common(), D=Db, p=Db * U(0.08, 0.18), L=Db * U(1, 6), Ej=U(60e9, 210e9), T=U(1, 400), K=U(0.1, 0.25), u=U(0.05, 0.3), relax=U(0, 0.1), nl=U(0.3, 1), Pmax=U(500, 4e4), Pmin=U(0, 400),
                              config=ch(['nut', 'tapped']))))
        a = U(0.01, 0.2)
        V.append(('cylinder', dict(common(), a=a, b=a * U(1.05, 3), L=U(0.1, 2), pi=U(1e6, 2e8), po=ch([0, U(0, 5e7)]), piMin=U(0, 9e5), closed=ch([True, False]))))
        R = U(0.01, 0.1)
        V.append(('shrinkFit', dict(FS=U(1.2, 3), A=ch([0, R * U(0.2, 0.8)]), R=R, C=R * U(1.3, 3), Lf=U(0.01, 0.1), delta=R * U(2e-4, 2e-3), Es=U(70e9, 210e9), nus=U(0.25, 0.35), nuh=U(0.25, 0.35), mu=U(0.05, 0.3), Treq=ch([None, U(10, 5000)]))))
        b = U(0.05, 0.6); rpm = U(500, 30000)
        V.append(('disk', dict(common(), b=b, a=b * U(0.05, 0.95), t=U(0.005, 0.1), rpm=rpm, rpmMin=rpm * U(0, 0.95), nu=U(0.2, 0.4), shape=ch(['solid', 'pierced', 'rim']))))
        dc = U(0.005, 0.1)
        V.append(('column', dict(FS=U(1.2, 3), section=ch(['round', 'tube', 'rect']), d=dc, di=dc * U(0.3, 0.9), bw=U(0.005, 0.1), h=U(0.005, 0.1), L=U(0.05, 3), C=ch([0.25, 1, 2.05, 4]), P=U(100, 1e6))))
        V.append(('gear', dict(common(), m=ch([1e-3, 2e-3, 3.18e-3, 5e-3, 8e-3]), N1=rnd.randint(17, 40), N2=rnd.randint(17, 120), phi=ch([14.5, 20, 25]), F=U(5e-3, 60e-3), T=U(5, 2000), Y=U(0.25, 0.5), rpm=ch([None, U(100, 12000)]),
                              Ka=U(1, 2), Ks=U(1, 1.3), Km=U(1, 2), Kv=U(0.5, 1), E2=ch([None, U(70e9, 210e9)]), nu=U(0.25, 0.35), sigHallow=ch([None, U(5e8, 1.6e9)]), Sat=ch([None, U(1e8, 5e8)]))))
        Fr = 10 ** U(2, 4.5)
        V.append(('rolling', dict(mode=ch(['ball', 'roller']), Fr=Fr, Fa=ch([0, Fr * U(0, 1.5)]), X=ch([1, U(0.3, 1)]), Y=ch([0, U(0.3, 2.5)]), C=Fr * U(1.5, 30), C0=ch([None, Fr * U(0.5, 20)]), P0=ch([None, Fr * U(0.5, 3)]),
                                 rpm=10 ** U(1, 4.3), Lreq=10 ** U(2, 5), rel=ch([0.5, 0.9, 0.95, 0.99, 0.999]), e=ch([0, 0, 1.5, U(1, 2)]), a23=ch([1, U(0.3, 6)]), nb=ch([1, 1, 2, 5]))))
        dj = 10 ** U(-2, -0.6)
        V.append(('journal', dict(mode='static', d=dj, l=dj * U(0.2, 1.5), cd=dj * 10 ** U(-3.3, -2.5), mu=10 ** U(-3, -0.7), rpm=10 ** U(1.5, 4.3), W=dj * dj * 10 ** U(5, 7.3), hreq=ch([None, U(1e-6, 2e-5)]), pAllow=ch([None, U(1e6, 3e7)]), pvAllow=ch([None, U(1e6, 1e8)]))))
    return [(fn, inp, ch(mats), ch(fats)) for fn, inp in V]

def compare(module=JS, verbose=True):
    V = vectors()
    res = node([dict(fn=fn, args=[inp, mat, fat]) for fn, inp, mat, fat in V], module)
    bad, nkeys = [], 0
    for (fn, inp, mat, fat), r in zip(V, res):
        if 'err' in r: bad.append((fn, 'JS error', r['err'])); continue
        js_v, py_v = r['ok'], PY[fn](inp, mat, fat)
        for k, pv in py_v.items():
            jv = js_v.get(k)
            if pv is None:
                if jv is not None: bad.append((fn, k, f'js {jv} py None'))
                continue
            nkeys += 1
            if isinstance(pv, bool) or isinstance(jv, bool): ok = pv == jv
            elif jv is None: ok = False
            elif math.isinf(pv) or math.isinf(jv): ok = pv == jv
            else: ok = abs(jv - pv) <= 1e-7 * max(abs(pv), abs(jv)) + (1e-3 if k in ('sr_b', 'sr_a') else 1e-300)     # sr_b is a difference of large numbers (it is -po, often 0): absolute 1e-3 Pa
            if not ok: bad.append((fn, k, f'js {jv} py {pv}'))
        for k in ('n_fatigue', 'n_static', 'life'):                # a number in JS where Python declines to give one
            if js_v.get(k) is not None and py_v.get(k) is None and k in py_v: bad.append((fn, k, 'js has a value, py None'))
    return V, nkeys, bad

def main():
    fails = 0
    W = worked()
    for n, got, want, tol in W:
        ok = got is not None and abs(got - want) <= tol * abs(want)
        fails += not ok
        if not ok: print(f'FAIL {n}: {got} vs {want} (tol {tol:.2%})')
    print(f'A. worked examples: {sum(1 for n, g, w, t in W if g is not None and abs(g - w) <= t * abs(w))}/{len(W)} pass (Python and JavaScript, corrected source values)')
    V, nkeys, bad = compare()
    for b in bad[:25]: print('FAIL vector', *b)
    by = {}
    for fn, *_ in V: by[fn] = by.get(fn, 0) + 1
    print(f'B. shared vectors: {len(V)} cases ({", ".join(f"{k} {v}" for k, v in by.items())}), {nkeys} outputs compared, {len(bad)} mismatches')
    fails += len(bad)
    killed = None
    if '--mutate' in sys.argv: mf = mutate(); fails += mf; killed = mf == 0
    if '--mutate' in sys.argv:      # the stamp shown on the Data page is written only by a full run
        import datetime
        json.dump(dict(status='PASS' if not fails else 'FAIL', mismatches=fails, date=datetime.date.today().isoformat(), worked_examples=len(W), vectors=len(V), outputs_compared=nkeys, all_mutants_killed=killed),
                  open(ROOT / 'public/data/machine_calc_verify.json', 'w'), indent=1)
    print('PASS' if not fails else 'FAIL'); sys.exit(1 if fails else 0)

# ======================================================================= C. mutation test
MUT = [   # (what, text in machine.js, replacement)
    ('shaft: von Mises 3/4 -> 1/2 on torque (eq. 5)', '0.75 * Tp * Tp)                        // RP1123 eq. 5', '0.5 * Tp * Tp)'),
    ('shaft: eq. 18 mean bending over yield instead of ultimate', '(Mm / mat.su + Ma / sf)', '(Mm / mat.sy + Ma / sf)'),
    ('shaft: elliptic mean term dropped', ' + (Mm * Mm + 0.75 * Tm * Tm) / mat.sy ** 2))', '))'),
    ('size factor exponent', 'Math.pow(dmm / 7.6, -0.068)', 'Math.pow(dmm / 7.6, -0.086)'),
    ('reliability: standard deviation 8 % -> 5 %', '(rel, s = 0.08)', '(rel, s = 0.05)'),
    ('Neuber: sqrt dropped from the notch radius', '1 / (1 + sqrtA / Math.sqrt(r))', '1 / (1 + sqrtA / r)'),
    ('steel rule: 0.5 -> 0.45', '0.5 * su : 700e6', '0.45 * su : 700e6'),
    ('steel rule: one-cycle strength', 'su + 345e6', 'su + 245e6'),
    ('S/N: exponent A3 ignored', "Math.pow(1 - R, eq.seq.A3)", "Math.pow(1 - R, 1)"),
    ('S/N: A4 dropped', '(eq.A4 + Math.pow(10, (eq.A1 - Math.log10(N)) / eq.A2) + seqOff(eq))', '(Math.pow(10, (eq.A1 - Math.log10(N)) / eq.A2) + seqOff(eq))'),
    ('Wahl 0.615 -> 0.5', '0.615 / C', '0.5 / C'),
    ('Bergstrasser denominator', '(4 * C - 3)', '(4 * C - 4)'),
    ('spring rate: D^3 -> D^2', '(8 * Na * D ** 3)', '(8 * Na * D ** 2)'),
    ('spring buckling C2', '2 * PI * PI * (mat.E - G) / (2 * G + mat.E), lam', '2 * PI * PI * (mat.E - G) / (G + mat.E), lam'),
    ('bolt stress area constant', '0.9743 * p', '0.9382 * p'),
    ('bolt member stiffness: 2.5 D -> 2 D', '(L + 2.5 * D)))', '(L + 2.0 * D)))'),
    ('bolt: load factor uses joint stiffness', 'v.phi = v.Kb / (v.Kb + v.Kj)', 'v.phi = v.Kj / (v.Kb + v.Kj)'),
    ('bolt: relaxation ignored', '(1 - u) / (1 + relax)', '(1 - u)'),
    ('Lame hoop: the misprint of AFFDL eq. 8-36 (sign of the second term)', "(b * b - a * a) + a * a * b * b * (pi - po)", "(b * b - a * a) - a * a * b * b * (pi - po)"),
    ('shrink fit: Poisson sign on the hub', '(C * C - R * R) + nuh)', '(C * C - R * R) - nuh)'),
    ('disk: pierced-disk Ks', '(x * x + 1) / (3 + nu + x * x * (1 - nu))', '(x * x + 1) / (3 + nu + x * x * (1 + nu))'),
    ('disk: solid-disk coefficient /8 -> /4', "shape === 'solid' ? (3 + nu) / 8", "shape === 'solid' ? (3 + nu) / 4"),
    ('disk: kinetic energy', '0.25 * v.mass * w * w * (b * b + a * a)', '0.5 * v.mass * w * w * (b * b + a * a)'),
    ('column: Johnson 4 pi^2 -> 2 pi^2', 's * s / (4 * PI * PI * E)', 's * s / (2 * PI * PI * E)'),
    ('column: transition slenderness', 'PI * Math.sqrt(2 * E / Fco) ', 'PI * Math.sqrt(E / Fco) '),
    ('column: effective length', 'v.Le = L / Math.sqrt(C)', 'v.Le = L / C'),
    ('gear: Lewis with diametral pitch squared', 'v.Wt / (F * m * Y)', 'v.Wt / (F * m * m * Y)'),
    ('gear: Hertz without 1/pi', 'Math.sqrt(wLine / PI * (1 / r1', 'Math.sqrt(wLine * (1 / r1'),
    ('gear: pitting-life load exponent', 'Math.pow(WN, -4.3)', 'Math.pow(WN, -3.3)'),
    ('gear: addendum', 'v.ra1 = v.rp1 + m', 'v.ra1 = v.rp1 + 1.25 * m'),
    ('bearing: roller exponent 10/3 -> 3', 'v.p = roller ? 10 / 3 : 3', 'v.p = roller ? 3 : 3'),
    ('bearing: ball exponent 3 -> 10/3', 'v.p = roller ? 10 / 3 : 3', 'v.p = roller ? 10 / 3 : 10 / 3'),
    ('bearing: equivalent load, axial factor on the radial load', 'v.P = X * Fr + Y * Fa', 'v.P = Y * Fr + X * Fa'),
    ('bearing: life law inverted', '(C, P, p) => Math.pow(C / P, p)', '(C, P, p) => Math.pow(P / C, p)'),
    ('bearing: hours, 60 -> 3600', 'Lmillion * 1e6 / (60 * rpm)', 'Lmillion * 1e6 / (3600 * rpm)'),
    ('bearing: Weibull reference 90 % -> 50 %', 'weibullFactor = (S, e) => Math.pow(Math.log(1 / S) / Math.log(1 / 0.9), 1 / e)', 'weibullFactor = (S, e) => Math.pow(Math.log(1 / S) / Math.log(1 / 0.5), 1 / e)'),
    ('bearing: Weibull exponent 1/e -> e', 'weibullFactor = (S, e) => Math.pow(Math.log(1 / S) / Math.log(1 / 0.9), 1 / e)', 'weibullFactor = (S, e) => Math.pow(Math.log(1 / S) / Math.log(1 / 0.9), e)'),
    ('bearing: Lundberg-Palmgren slope of ball bearings 10/9 -> 1.5', 'roller ? 9 / 8 : 10 / 9', 'roller ? 9 / 8 : 1.5'),
    ('bearing: series life exponent', 'L * Math.pow(n, -1 / e)', 'L * Math.pow(n, -1)'),
    ('bearing: required C, life exponent p -> 3', 'Math.pow(nb, -1 / v.e)), 1 / v.p)', 'Math.pow(nb, -1 / v.e)), 1 / 3)'),
    ('bearing: required C ignores the reliability factor', 'v.L_req / (v.a1 * a23 * Math.pow(nb', 'v.L_req / (a23 * Math.pow(nb'),
    ('bearing: static safety inverted', 'inp.C0 / v.P0 : null', 'v.P0 / inp.C0 : null'),
    ('journal: Ocvirk capacity number, 16 n^2 -> 8 n^2', 'PI * PI * (1 - n * n) + 16 * n * n))', 'PI * PI * (1 - n * n) + 8 * n * n))'),
    ('journal: Ocvirk capacity number, (1 - n^2)^2 -> (1 - n^2)', 'n => (1 - n * n) ** 2 / (PI * n', 'n => (1 - n * n) / (PI * n'),
    ('journal: Sommerfeld long bearing 12 pi^2 -> 6 pi^2', '/ (12 * PI * PI * n)', '/ (6 * PI * PI * n)'),
    ('journal: attitude angle pi/4 -> pi/2', 'Math.atan(PI * Math.sqrt(1 - n * n) / (4 * n))', 'Math.atan(PI * Math.sqrt(1 - n * n) / (2 * n))'),
    ('journal: peak-pressure position 24 n^2 -> 12 n^2', 'Math.sqrt(1 + 24 * n * n)', 'Math.sqrt(1 + 12 * n * n)'),
    ('journal: peak-pressure ratio 6 pi -> 3 pi', 'k: Cn * 6 * PI * n', 'k: Cn * 3 * PI * n'),
    ('journal: friction ratio 1/sqrt(1 - n^2) -> 1/(1 - n^2)', 'fr: 1 / Math.sqrt(1 - n * n) }', 'fr: 1 / (1 - n * n) }'),
    ('journal: Sommerfeld number, clearance ratio not squared', 'v.S = mu * N / v.p * (d / cd) ** 2', 'v.S = mu * N / v.p * (d / cd)'),
    ('journal: capacity number, l/d not squared', 'v.Cn = v.S * v.ld ** 2', 'v.Cn = v.S * v.ld'),
    ('journal: minimum film c (1 - n) -> c (1 + n)', 'v.hmin = cd / 2 * (1 - v.n)', 'v.hmin = cd / 2 * (1 + v.n)'),
    ('journal: Petroff 2 pi^2 -> pi^2', 'v.F0 = 2 * PI * PI * mu', 'v.F0 = PI * PI * mu'),
    ('journal: speed in rpm instead of rev/s', 'const N = rpm / 60, v = {}', 'const N = rpm, v = {}'),
    ('journal: oil flow without the factor 1/2', 'cd * N / 2 * v.n', 'cd * N * v.n'),
    ('Goodman: mean stress over yield', 'const goodman = (sa, sm, Se, su) => 1 / (sa / Se + sm / su)', 'const goodman = (sa, sm, Se, su) => 1 / (sa / Se + sm / (0.9 * su))'),
]
def mutate():
    src = JS.read_text(); tmp = Path(tempfile.mkdtemp(prefix='machmut_')); survived = []
    try:
        for what, old, new in MUT:
            if src.count(old) != 1: print(f'MUTANT NOT APPLICABLE ({src.count(old)} matches): {what}'); survived.append(what); continue
            f = tmp / 'machine.js'; f.write_text(src.replace(old, new))
            try:
                W = worked(f); nw = sum(1 for n, g, w, t in W if n.startswith('JS') and not (g is not None and abs(g - w) <= t * abs(w)))
                _, _, bad = compare(f)
            except Exception as e: nw, bad = 1, [('crash', str(e)[:80])]
            if nw + len(bad) == 0: survived.append(what)
            print(f'  mutant {"KILLED " if nw + len(bad) else "SURVIVED"} ({nw} worked examples, {len(bad)} vector outputs fail): {what}')
    finally: shutil.rmtree(tmp, ignore_errors=True)
    print(f'C. mutation test: {len(MUT) - len(survived)}/{len(MUT)} mutants killed')
    return len(survived)

if __name__ == '__main__': main()
