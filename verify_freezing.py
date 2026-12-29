#!/usr/bin/env python3
"""verify_freezing.py -- independent check of public/data/freezing.json (build_freezing.py) and of src/lib/freezing.js.

Shares no code with the builder and does not import extract_labels: the raw pycalphad arrays (phase names, X, NP of
referee3/grids_v21/*.npz) are read directly, and the rules are implemented again from the builder's docstring.

A. Scope and shape: one entry per assessed system and side, arrays aligned, temperatures on the grid and monotonic,
   k = cs / cl, liquid richer than solid on dn branches and the reverse on up branches; the two conventions of the
   file (c_ref, hom_flag) are the constants of the builder and are described as conventions.
B. Tie lines against the raw grid: every served (cs, cl) must be two vertices of one grid cell of that isotherm, the
   solid with the stored name and the other a liquid, and where the cell holds only those two the stored phase amounts
   NP must satisfy the lever rule at the cell composition (2e-3). NP is not used by the builder.
C. The branches themselves (which isotherms, which solid, where they stop, the end kind, fields, meeting points T0 and
   a) recomputed from the raw grid by a second implementation. Also: every dn tie line of a first branch that
   solubility.json classifies as a solidus point equals the served solidus and its partner in windows.json.
D. Liquidus and first liquid against grid columns: for compositions on a grid column inside a branch, the liquidus of
   freezing.js must lie between the highest isotherm that is not all liquid and the next one, and the solidus bracket
   must meet the bracket of the lowest isotherm that holds liquid (tolerance 0.6 K).
E. The arithmetic of src/lib/freezing.js (through scripts/freezing_harness.mjs) against a Python implementation that
   integrates the Scheil equation numerically (adaptive quadrature of dC / (C - Cs) with Cs interpolated on the liquid
   composition) instead of the closed form per segment: named cases, seeded random compositions on every kind of
   branch, the ranking of every base at c_ref, a synthetic straight-line diagram with the textbook closed form
   f_L = (C_E / C_0)^(-1 / (1 - k)), zero range at the pure base, at every congruent meeting point and for k = 1.
F. --mutate: every listed perturbation of freezing.json (in memory) must be caught by A to C, and every listed
   perturbation of freezing.js by D or E.

Prints the Scheil result of Al-4.5 wt.% Cu (the plan's acceptance case; weight to atomic fraction with the served
atomic weights).

Run: CUDA_VISIBLE_DEVICES="" /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_freezing.py [nproc] [--mutate]
"""
import json, sys, copy, datetime, math, random, re, shutil, subprocess, tempfile
from pathlib import Path
from multiprocessing import Pool
import numpy as np

HERE = Path(__file__).resolve().parent; NC = HERE.parent
GRIDS = NC / 'referee3/grids_v21'
DATA = HERE / 'public/data'
LIB = HERE / 'src/lib/freezing.js'; HARN = HERE / 'scripts/freezing_harness.mjs'
NPMIN = 1e-4; MERGE = 0.01
TOLC = 2e-5; TOLT = 0.11


def is_liq(name):
    n = name.upper()
    return not n.startswith('GAS') and (n.startswith('LIQUID') or 'LIQ' in n or n == 'ION')


def is_fluid(name):
    n = name.upper()
    return n.startswith('LIQUID') or n.startswith('GAS') or 'LIQ' in n or n == 'ION'


# ======================================================================= raw grid, second implementation
def raw(pair):
    z = np.load(GRIDS / f'{pair}.npz', allow_pickle=False)
    ph = np.char.strip((z['phase_c'] if 'phase_c' in z.files else z['phase']).astype(str))
    return z['T'].astype(float), z['x'].astype(float), ph, z['X'].astype(float), z['NP'].astype(float)


def profile(pair, side):
    """per isotherm (below the first all-fluid one): cells from the base end, each a list of (u, name) by rising u;
    vertices of one name closer than MERGE are one; also the raw (name, u, amount) vertices"""
    T, x, ph, X, NP = raw(pair)
    NT, NX = ph.shape[:2]
    rows, rawv = [], []
    for ti in range(NT):
        cells, rv = [], []
        for xi in (range(NX) if side == 'A' else range(NX - 1, -1, -1)):
            v = [(float(X[ti, xi, j]) if side == 'A' else 1 - float(X[ti, xi, j]), str(ph[ti, xi, j]), float(NP[ti, xi, j])) for j in range(ph.shape[2])
                 if ph[ti, xi, j] and ph[ti, xi, j] != 'nan' and np.isfinite(NP[ti, xi, j]) and NP[ti, xi, j] > NPMIN]
            rv.append(v)
            # merge in the grid's own composition order (x of B rising), as the label reader does
            vs = sorted(v, key=lambda t: (t[0] if side == 'A' else -t[0]))
            keep = []
            for u, n, _ in vs:
                if keep and keep[-1][1] == n and abs(keep[-1][0] - u) < MERGE: continue
                keep.append((u, n))
            cells.append(sorted(keep))
        if all(c and all(is_fluid(n) for _, n in c) for c in cells): cap_end = cells[0]; break
        rows.append(cells); rawv.append(rv)
    else: cap_end = None
    u = [float(v) for v in x] if side == 'A' else [1 - float(v) for v in x[::-1]]
    return [float(t) for t in T[:len(rows)]], u, rows, rawv, cap_end


def down_tie(cells):
    if not cells[0] or is_liq(cells[0][0][1]): return None
    for k, c in enumerate(cells):
        if len(c) == 0: return None
        liq = [u for u, n in c if is_liq(n)]
        if liq:
            lo = min(liq)
            under = [(u, n) for u, n in c if not is_liq(n) and u < lo]
            if not under: return None
            us, ns = max(under)
            for later in cells[k + 1:]:
                if len(later) == 1 and is_liq(later[0][1]) and later[0][0] < lo - 1e-6: return None
            return dict(ph=ns, cs=us, cl=lo, k=k)
    return None


def liquid_field(cells, k, solid):
    """far edge of the liquid field entered at cell k and what closes it"""
    j = k
    while j < len(cells):
        liq = [u for u, n in cells[j] if is_liq(n)]
        if len(liq) != 1 or any(not is_liq(n) and (n != solid or u >= liq[0]) for u, n in cells[j]): break
        j += 1
    if j == len(cells): return 1.0, 'end'
    liq = sorted(u for u, n in cells[j] if is_liq(n))
    if not liq: return max(u for c in cells[k:j] for u, n in c if is_liq(n)), None
    over = sorted((u, n) for u, n in cells[j] if not is_liq(n) and u > liq[0])
    return liq[0], (over[0][1] if len(cells[j]) == 2 and over else None)


def up_tie(cells):
    if not cells[0] or not is_liq(cells[0][0][1]): return None
    k = 0
    while k < len(cells) and len(cells[k]) == 1 and is_liq(cells[k][0][1]): k += 1
    if k == len(cells) or len(cells[k]) != 2: return None      # (an empty cell has no two vertices)
    liq = [u for u, n in cells[k] if is_liq(n)]; sol = [(u, n) for u, n in cells[k] if not is_liq(n)]
    if len(liq) != 1 or len(sol) != 1 or sol[0][0] <= liq[0]: return None
    return dict(ph=sol[0][1], cs=sol[0][0], cl=liq[0], k=k)


def keepT(t, lo, hi):
    return (t, 'extrap') if lo <= t <= hi else (max(lo, min(hi, t)), 'clamp')


def rederive(pair):
    """the branches of both sides, from the raw grid, by the rules of the builder's docstring"""
    out = {}
    for side in 'AB':
        T, u, rows, _, cap_end = profile(pair, side)
        n = len(T); step = T[1] - T[0]
        own = {r[0][0][1] for r in rows if r[0] and not is_fluid(r[0][0][1])}
        solid_idx = [i for i in range(n) if rows[i][0] and rows[i][0][0][1] in own]
        brs = []
        if not solid_idx: out[side] = brs; continue
        iS = solid_idx[-1]; base_ph = rows[iS][0][0][1]

        def follow(i, need, cl_min):
            t = down_tie(rows[i])
            if t is None or t['ph'] not in own or (need and t['ph'] != need) or t['cl'] < cl_min: return None
            seq = []
            while True:
                hi, far = liquid_field(rows[i], t['k'], t['ph'])
                seq.append(dict(i=i, cs=t['cs'], cl=t['cl'], hi=hi, far=far))
                if i == 0: break
                nx = down_tie(rows[i - 1])
                if nx is None or nx['ph'] != t['ph'] or nx['cl'] < t['cl'] or nx['cl'] > hi: break
                i -= 1; t = nx
            return t['ph'], seq

        def ending(solid, seq):
            L = seq[-1]
            if L['i'] == 0: return dict(kind='floor')
            j = L['i'] - 1; cells = rows[j]
            right = max(L['hi'], L['cl'])
            idx = [q for q in range(len(u)) if L['cs'] <= u[q] <= right]
            if not idx: idx = [int(np.argmin([abs(v - right) for v in u]))]
            fields = []
            for q in idx:
                nm = ' + '.join(nn for _, nn in cells[q])
                if nm and nm not in fields: fields.append(nm)
            has_liq = any(is_liq(nn) for q in idx for _, nn in cells[q])
            lows = [min(uu for uu, _ in c) for i in range(j + 1) for c in rows[i] if any(is_liq(nn) for _, nn in c)]
            lq = round(min(lows), 5) if lows else None
            if any(len(cells[q]) == 0 for q in idx): return dict(kind='unread', T=round(T[j], 1), fields=fields, lq=lq)
            single = (not has_liq) and len({tuple(nn for _, nn in cells[q]) for q in idx}) == 1 and len(cells[idx[0]]) == 1
            e = dict(T=round(T[j], 1), fields=fields)
            if has_liq: e['kind'] = 'liquid'; e['lq'] = lq
            elif single and L['far'] == 'end':
                e['kind'] = 'pure'
                if len(seq) > 1 and L['cl'] > seq[-2]['cl']:
                    tt, how = keepT(T[L['i']] + (1 - L['cl']) * (T[L['i']] - T[seq[-2]['i']]) / (L['cl'] - seq[-2]['cl']), T[j], T[L['i']])
                else: tt, how = (T[j] + T[L['i']]) / 2, 'mid'
                e['a'] = [round(tt, 1), 1.0, how]
            elif single and L['far'] == solid:
                e['kind'] = 'congruent'; got = None
                if len(seq) > 1 and seq[-2]['far'] == solid:
                    P = seq[-2]; dT = T[L['i']] - T[P['i']]
                    s_lo = (L['cl'] - P['cl']) / dT; s_hi = (L['hi'] - P['hi']) / dT
                    if s_hi > s_lo:
                        tt = T[L['i']] - (L['hi'] - L['cl']) / (s_hi - s_lo); cc = L['cl'] + s_lo * (tt - T[L['i']])
                        if T[j] <= tt <= T[L['i']] and L['cl'] <= cc <= L['hi']: got = [round(tt, 1), round(cc, 5), 'extrap']
                e['a'] = got or [round((T[j] + T[L['i']]) / 2, 1), round((L['cl'] + L['hi']) / 2, 5), 'mid']
            else:
                q = min(idx, key=lambda q: abs(u[q] - L['cl'])); names = [nn for _, nn in cells[q]]
                if len(names) == 2 and solid in names:
                    e['kind'] = 'eutectic'; e['q'] = names[1] if names[0] == solid else names[0]
                else: e['kind'] = 'solid'
            return e

        melt = rows[iS + 1][0] if iS + 1 < n else cap_end
        if not melt or not is_liq(melt[0][1]): out[side] = brs; continue
        hiT = T[iS + 1] if iS + 1 < n else T[iS] + step
        raises = False; t = None
        if iS + 1 < n:
            nl = 0
            while nl < len(rows[iS + 1]) and len(rows[iS + 1][nl]) == 1 and is_liq(rows[iS + 1][nl][0][1]): nl += 1
            raises = nl < len(rows[iS + 1]) and base_ph in [nn for _, nn in rows[iS + 1][nl]]
            t = up_tie(rows[iS + 1])
        lead = 0
        while lead < len(rows[iS]) and len(rows[iS][lead]) == 1 and rows[iS][lead][0][1] == base_ph: lead += 1
        if lead == len(rows[iS]): reach = 1.0
        else:
            srt = sorted(rows[iS][lead])
            reach = srt[0][0] if srt and srt[0][1] == base_ph else (u[lead - 1] if lead else 0.0)
        if raises and t and t['ph'] == base_ph and reach >= t['cs']:
            seq = []; i = iS + 1
            while i < n:
                t = up_tie(rows[i])
                if not t or t['ph'] != base_ph: break
                seq.append((i, t['cs'], t['cl'])); i += 1
            b = dict(ph=base_ph, dir='up', T=[round(T[i], 1) for i, _, _ in seq], cs=[round(s, 5) for _, s, _ in seq], cl=[round(l, 5) for _, _, l in seq])
            if len(seq) > 1 and seq[1][2] > seq[0][2]:
                t0, how = keepT(T[iS + 1] - seq[0][2] * (T[seq[1][0]] - T[iS + 1]) / (seq[1][2] - seq[0][2]), T[iS], T[iS + 1])
            else: t0, how = (T[iS] + T[iS + 1]) / 2, 'mid'
            b['T0'] = [round(t0, 1), how]; b['end'] = dict(kind='top'); brs.append(b)
        got = follow(iS, base_ph, 0.0)
        while got:
            solid, seq = got
            b = dict(ph=solid, dir='dn', T=[round(T[r['i']], 1) for r in seq], cs=[round(r['cs'], 5) for r in seq], cl=[round(r['cl'], 5) for r in seq])
            if not brs and not raises:
                if len(seq) > 1 and seq[1]['cl'] > seq[0]['cl']:
                    t0, how = keepT(T[iS] + seq[0]['cl'] * (T[iS] - T[seq[1]['i']]) / (seq[1]['cl'] - seq[0]['cl']), T[iS], hiT)
                else: t0, how = (T[iS] + hiT) / 2, 'mid'
                b['T0'] = [round(t0, 1), how]
            b['end'] = ending(solid, seq); brs.append(b)
            nxt = seq[-1]['i'] - 1
            got = follow(nxt, None, seq[-1]['cl']) if b['end']['kind'] == 'liquid' and nxt >= 0 else None
        out[side] = brs
    return pair, out


def grid_facts(arg):
    """B in the worker (tie lines of the served branches against the raw vertices, lever rule with NP), and for D, per
    side and grid column, which isotherms hold liquid and which are all liquid"""
    pair, served = arg
    res = {}
    for side in 'AB':
        T, u, rows, rawv, _ = profile(pair, side)
        Tn = [round(t, 1) for t in T]; at = {t: i for i, t in enumerate(Tn)}
        badB = []
        for bi, b in enumerate(served.get(side, []) if isinstance(served, dict) else []):
            tag = f'{pair} {side} branch {bi}'
            for t, cs, cl in zip(b.get('T', []), b.get('cs', []), b.get('cl', [])):
                hit = False; lever = None
                for q, c in enumerate(rawv[at[t]] if t in at else []):
                    so = [x for x in c if x[1] == b['ph'] and abs(x[0] - cs) < TOLC]; li = [x for x in c if is_liq(x[1]) and abs(x[0] - cl) < TOLC]
                    if so and li:
                        hit = True
                        if len(c) == 2 and {x[1] for x in c} == {b['ph'], li[0][1]}:
                            tot = so[0][2] + li[0][2]
                            lever = abs(li[0][2] / tot - (u[q] - so[0][0]) / (li[0][0] - so[0][0])) if tot > 0 and li[0][0] != so[0][0] else 0
                            if lever < 2e-3: break
                if not hit: badB.append(f'B tie line not a cell of the grid {tag} {t} {cs} {cl}')
                elif lever is not None and lever >= 2e-3: badB.append(f'B lever rule {tag} {t} {round(lever, 4)}')
        res[side] = dict(T=Tn, u=u, badB=badB,
                         has=np.array([[any(is_liq(n) for _, n in rows[i][q]) for q in range(len(u))] for i in range(len(T))], bool),
                         empty=np.array([[len(rows[i][q]) == 0 for q in range(len(u))] for i in range(len(T))], bool).any(axis=0),
                         allq=np.array([[bool(rows[i][q]) and all(is_liq(n) for _, n in rows[i][q]) for q in range(len(u))] for i in range(len(T))], bool))
    return pair, res


# ======================================================================= Python twin of freezing.js (numerical Scheil)
def pts(b):
    p = []
    if b.get('T0'): p.append((b['T0'][0], 0.0, 0.0))
    p += list(zip(b['T'], b['cs'], b['cl']))
    if b['end'].get('a'): p.append((b['end']['a'][0], b['end']['a'][1], b['end']['a'][1]))
    return p


def locate(p, col, c):
    for j in range(len(p) - 1):
        a, b = p[j][col], p[j + 1][col]
        if min(a, b) <= c <= max(a, b): return j, (0.0 if a == b else (c - a) / (b - a))
    if len(p) == 1 and p[0][col] == c: return 0, 0.0
    return None


def val(p, j, w, col): return p[j][col] + w * (p[j + 1][col] - p[j][col]) if j + 1 < len(p) else p[j][col]


def py_solidus(br, q0, j0, c, T_start, cs_start, b_start, liquid_at_start):
    """the solid line just below the lowest tie line on which the alloy still holds liquid (cs < c < cl), following
    the dn branches that continue below a 'liquid' end; low None where liquid may still be present below the tie lines read"""
    seq = [(T_start, cs_start, b_start, liquid_at_start)]
    q = q0
    while q < len(br) and br[q]['dir'] == 'dn':
        P = pts(br[q])
        for j in range(j0 if q == q0 else 0, len(P)): seq.append((P[j][0], P[j][1], q, P[j][1] < c < P[j][2]))
        if br[q]['end']['kind'] != 'liquid': break
        q += 1
    wet = [i for i, x in enumerate(seq) if x[3]]
    e = br[seq[-1][2]]['end']
    may = e['kind'] in ('liquid', 'unread') and e.get('lq') is not None and c >= e['lq']
    if not wet: return [None if may else seq[0][0], seq[0][0]]
    m = wet[-1]
    if m == len(seq) - 1: return [e['T'] if e['kind'] in ('eutectic', 'solid') else None, seq[m][0]]
    a, nx = seq[m], seq[m + 1]
    if nx[2] != a[2]: return [None if may else nx[0], a[0]]
    t = nx[0] if nx[1] == a[1] else a[0] + (nx[0] - a[0]) * (c - a[1]) / (nx[1] - a[1])
    return [None if may else t, t]


def py_at(br, c):
    if not br: return dict(status='none')
    for bi, b in enumerate(br):
        p = pts(b); L = locate(p, 2, c)
        if L is None: continue
        TL = val(p, *L, 0); cs0 = val(p, *L, 1)
        if b['dir'] == 'up': S = locate(p, 1, c); t = val(p, *S, 0); TS = py_solidus(br, bi + 1, 0, c, t, c, bi, False)
        elif cs0 >= c: TS = [TL, TL]
        else: TS = py_solidus(br, bi, L[0] + 1, c, TL, cs0, bi, True)
        return dict(status='ok', bi=bi, TL=TL, TS=TS, eq=[TL - TS[1], None if TS[0] is None else TL - TS[0]], cs0=cs0, j=L[0])
    return dict(status='beyond' if c > max(q[2] for b in br for q in pts(b)) else 'gap')


def quad_piece(a, sa, b, sb):
    """integral of dC / (C - Cs(C)) on one straight piece, by adaptive quadrature (not the closed form)"""
    from scipy.integrate import quad
    if a == b: return 0.0
    if a - sa == 0 or b - sb == 0: return math.inf
    f = lambda C: 1.0 / (C - (sa + (C - a) * (sb - sa) / (b - a)))
    v, _ = quad(f, a, b, epsabs=1e-13, epsrel=1e-12, limit=200)
    return v


def py_scheil(br, c):
    e = py_at(br, c)
    if e['status'] != 'ok': return dict(status=e['status'])
    b = br[e['bi']]; p = pts(b); TL = e['TL']
    if c == 0 or e['cs0'] == c: return dict(status='ok', bi=e['bi'], last='none', range=[0, 0], Tend=TL, cL=c, fL=0.0, ext=None)
    if b['dir'] == 'up': return dict(status='ok', bi=e['bi'], last='base', range=[TL - b['T0'][0]] * 2, Tend=b['T0'][0], cL=0, fL=0.0, ext=None)
    first = 1 if b.get('T0') else 0; last = first + len(b['T']) - 1
    I = 0.0; a, sa = c, e['cs0']
    for j in range(e['j'] + 1, last + 1):
        I += quad_piece(a, sa, p[j][2], p[j][1]); a, sa = p[j][2], p[j][1]
    started = e['j'] + 1 <= last
    fL = math.exp(-I) if I != math.inf else 0.0
    if b['end'].get('a'):
        Ta = b['end']['a'][0]
        return dict(status='ok', bi=e['bi'], last=b['end']['kind'], range=[TL - Ta, TL - Ta], Tend=p[last][0] if started else None, cL=p[last][2] if started else None, fL=fL if started else None, ext=None)
    r = dict(status='ok', bi=e['bi'], last='invariant', Tend=p[last][0], cL=p[last][2], fL=fL, range=[TL - p[last][0], TL - b['end']['T'] if b['end']['kind'] in ('eutectic', 'solid') else None], ext=None)
    if b['end'].get('T') is not None and last >= 1:
        q0, q1 = p[last - 1], p[last]; g = (b['end']['T'] - q1[0]) / (q1[0] - q0[0])
        cl = q1[2] + g * (q1[2] - q0[2]); cs = q1[1] + g * (q1[1] - q0[1])
        if cl > q1[2] and cl <= 1 and cs >= 0 and cs < cl:
            x = quad_piece(q1[2], q1[1], cl, cs)
            r['ext'] = dict(T=b['end']['T'], cL=cl, fL=fL * math.exp(-x))
    return r


def side_of(F, pair, base):
    A, B = pair.split('-')
    return F['sys'][pair]['A' if base == A else 'B']


def py_rank(F, base, c):
    rows = []
    for k in F['sys']:
        A, B = k.split('-')
        if base not in (A, B): continue
        e = py_at(side_of(F, k, base), c)
        if e['status'] == 'ok': rows.append((B if A == base else A, e['eq'][0]))
    rows.sort(key=lambda t: (-t[1], t[0]))
    return dict(n=len(rows), rows=[[s, v, 1 + sum(1 for _, w in rows if w > v)] for s, v in rows])


def node(calls, module=None):
    r = subprocess.run(['node', str(HARN), str(module or LIB), str(DATA)], input=json.dumps(calls), capture_output=True, text=True, timeout=900)
    if r.returncode: raise RuntimeError(r.stderr[:800])
    return json.loads(r.stdout)


def close(a, b, tol=1e-7):
    if a is None or b is None: return a is None and b is None
    if isinstance(a, str) or isinstance(b, str): return a == b
    if isinstance(a, (list, tuple)): return isinstance(b, (list, tuple)) and len(a) == len(b) and all(close(x, y, tol) for x, y in zip(a, b))
    if isinstance(a, dict): return isinstance(b, dict) and set(a) == set(b) and all(close(a[k], b[k], tol) for k in a)
    return abs(a - b) <= tol * max(1.0, abs(a), abs(b))


# ======================================================================= checks
def check_data(F, SOL, WIN, PAIRS, R2, G, consts):
    bad = []
    add = lambda *a: bad.append(' '.join(str(x) for x in a))
    S = F.get('sys', {})
    if set(S) != set(SOL['sys']): add('A scope: systems differ from solubility.json', len(set(S) ^ set(SOL['sys'])))
    M = F.get('meta', {})
    for key in ('c_ref', 'hom_flag'):
        if M.get(key) != consts[key]: add('A meta', key, M.get(key), 'builder constant', consts[key])
        if 'convention' not in M.get('conventions', {}).get(key, ''): add('A meta: not described as a convention', key)
    nb = 0
    for k, v in S.items():
        if set(v) != {'A', 'B'}: add('A sides', k); continue
        for side in 'AB':
            if not isinstance(v[side], list): add('A side', k, side); continue
            g = G[k][side]; Tg = set(g['T'])
            for x in g['badB']: add(x)
            for bi, b in enumerate(v[side]):
                nb += 1; tag = f'{k} {side} branch {bi}'
                n = len(b.get('T', []))
                if not n or any(len(b.get(x, [])) != n for x in ('cs', 'cl', 'k')): add('A arrays', tag); continue
                if any(t not in Tg for t in b['T']): add('A T not on the grid', tag)
                d = np.diff(b['T'])
                if b['dir'] == 'dn' and not ((d < 0).all() and all(s < l for s, l in zip(b['cs'], b['cl']))): add('A dn order', tag)
                if b['dir'] == 'up' and not ((d > 0).all() and all(s > l for s, l in zip(b['cs'], b['cl']))): add('A up order', tag)
                if b['dir'] not in ('dn', 'up'): add('A dir', tag)
                if any(kk is None or abs(kk - s / l) > 6e-5 for kk, s, l in zip(b['k'], b['cs'], b['cl'])): add('A k', tag)
                if bi > 0 and 'T0' in b: add('A T0 on a further branch', tag)
                if b['dir'] == 'up' and (bi != 0 or 'T0' not in b): add('A up branch must be first and carry T0', tag)
            # C: second implementation
            mine = R2[k][side]
            if len(mine) != len(v[side]): add('C number of branches', k, side, len(v[side]), 'recomputed', len(mine)); continue
            for bi, (b, m) in enumerate(zip(v[side], mine)):
                tag = f'{k} {side} branch {bi}'
                if b['ph'] != m['ph'] or b['dir'] != m['dir']: add('C phase or direction', tag, b['ph'], b['dir'], m['ph'], m['dir']); continue
                if b['T'] != m['T']: add('C isotherms', tag, len(b['T']), len(m['T'])); continue
                if not (np.allclose(b['cs'], m['cs'], atol=TOLC, rtol=0) and np.allclose(b['cl'], m['cl'], atol=TOLC, rtol=0)): add('C compositions', tag)
                if ('T0' in b) != ('T0' in m) or ('T0' in b and (abs(b['T0'][0] - m['T0'][0]) > TOLT or b['T0'][1] != m['T0'][1])): add('C T0', tag, b.get('T0'), m.get('T0'))
                e, f = b['end'], m['end']
                if e.get('kind') != f.get('kind'): add('C end kind', tag, e.get('kind'), f.get('kind')); continue
                if e.get('T') != f.get('T') or e.get('fields') != f.get('fields') or e.get('q') != f.get('q') or ('lq' in e) != ('lq' in f) or (e.get('lq') is None) != (f.get('lq') is None) or (e.get('lq') is not None and abs(e['lq'] - f['lq']) > TOLC): add('C end', tag, e, f)
                if ('a' in e) != ('a' in f) or ('a' in e and (abs(e['a'][0] - f['a'][0]) > TOLT or abs(e['a'][1] - f['a'][1]) > TOLC or e['a'][2] != f['a'][2])): add('C meeting point', tag, e.get('a'), f.get('a'))
            # C: against the served solidus points
            if v[side] and v[side][0]['dir'] == 'dn':
                sol = SOL['sys'][k]; kd = {}
                for i0, i1, _, kk, _, _ in sol['seg' + side]:
                    for i in range(i0, i1 + 1): kd[sol['T'][i]] = (kk, i)
                b = v[side][0]
                for t, cs, cl in zip(b['T'], b['cs'], b['cl']):
                    if kd.get(t, ('', 0))[0] == 'l':
                        i = kd[t][1]
                        if abs(sol['s' + side][i] - cs) > TOLC or abs(WIN['sys'][k][side]['xp'][i] - cl) > TOLC: add('C served solidus differs', k, side, t)
    return bad, nb


def column_cases(F, G):
    """D: compositions on grid columns inside a branch"""
    rng = random.Random(11); cases = []
    for k, v in F['sys'].items():
        A, B = k.split('-')
        for side, base in (('A', A), ('B', B)):
            if not v[side]: continue
            g = G[k][side]
            hi = max(max(b['cl']) for b in v[side])
            cols = [q for q, uu in enumerate(g['u']) if 0 < uu <= hi]
            for q in rng.sample(cols, min(3, len(cols))): cases.append((k, side, base, q))
    return cases


def check_columns(F, G, cases, res):
    """res: three readings per case (at the column composition and 3e-4 either side: a vertex of the grid and a cell
    composition agree to about that); one of the three must fit the column"""
    bad = []
    for ci, (k, side, base, q) in enumerate(cases):
        trio = res[3 * ci:3 * ci + 3]
        if any('err' in r for r in trio): bad.append(f'D error {k} {side} {[r.get("err", "")[:120] for r in trio]}'); continue
        g = G[k][side]; T = g['T']; step = T[1] - T[0]
        if g['empty'][q]: continue                     # a cell of this column has no computed equilibrium: nothing to compare with
        not_all = [i for i in range(len(T)) if not g['allq'][i][q]]
        has = [i for i in range(len(T)) if g['has'][i][q]]
        msgs = []
        for r in (x['ok'] for x in trio):
            if r['status'] != 'ok': continue
            b = F['sys'][k][side][r['bi']]; m = None
            if b['dir'] == 'dn':
                below = [i for i in not_all if T[i] <= r['TL'] + 0.6]
                if not below or not (T[below[-1]] - 0.6 <= r['TL'] <= T[below[-1]] + step + 0.6): m = f'D liquidus {k} {side} col {q}: {r["TL"]:.1f} vs grid {T[below[-1]] if below else None}'
                elif below[-1] + 1 < len(T) and not g['allq'][below[-1] + 1][q]: m = f'D liquidus: isotherm above is not all liquid {k} {side} col {q}'
                elif has:
                    lo, hi = T[has[0]] - step, T[has[0]]          # the first liquid on heating lies between these
                    s_lo = r['TS'][0] if r['TS'][0] is not None else -1e9; s_hi = r['TS'][1]
                    if s_hi < lo - 0.6 or s_lo > hi + 0.6: m = f'D solidus {k} {side} col {q}: {r["TS"]} vs first liquid at {hi}'
            else:
                above = [i for i in range(len(T)) if g['allq'][i][q] and T[i] >= r['TL'] - 0.6]
                solid = [i for i in range(len(T)) if not g['has'][i][q] and T[i] <= r['TS'][1] + 0.6]
                if not above or not (T[above[0]] - step - 0.6 <= r['TL'] <= T[above[0]] + 0.6): m = f'D liquidus (up) {k} {side} col {q}: {r["TL"]:.1f}'
                elif not solid or not (T[solid[-1]] - 0.6 <= r['TS'][1] <= T[solid[-1]] + step + 0.6): m = f'D solidus (up) {k} {side} col {q}: {r["TS"]}'
            msgs.append(m)
        if msgs and all(m is not None for m in msgs): bad.append(msgs[0])
    return bad


def arithmetic_cases(F, EL):
    rng = random.Random(5); calls = []; expect = []
    sides = [(k, s, e) for k in F['sys'] for s, e in zip('AB', k.split('-'))]
    def both(k, base, c):
        br = side_of(F, k, base)
        calls.append(dict(fn='at', args=[f'{k}|{base}', c])); e = py_at(br, c); e.pop('j', None); expect.append(e)
        calls.append(dict(fn='scheil', args=[f'{k}|{base}', c])); expect.append(py_scheil(br, c))
    # named: Al-4.5 wt.% Cu and a k > 1 side
    mAl, mCu = EL['Al']['MAGPIE_AtomicWeight'], EL['Cu']['MAGPIE_AtomicWeight']
    c_alcu = (0.045 / mCu) / (0.045 / mCu + 0.955 / mAl)
    both('Al-Cu', 'Al', c_alcu); both('Cu-Ni', 'Cu', 0.3); both('Cu-Ni', 'Ni', 0.3); both('Al-Si', 'Al', 0.07); both('Fe-Ni', 'Fe', 0.1)
    by_kind = {}
    for k, s, e in sides:
        for b in F['sys'][k][s]: by_kind.setdefault((b['dir'], b['end']['kind']), []).append((k, e))
    for key, lst in sorted(by_kind.items()):
        for k, e in rng.sample(lst, min(60, len(lst))):
            br = side_of(F, k, e); top = max(max(b['cl']) for b in br)
            for c in (0.0, rng.uniform(0, top), rng.uniform(0, top), rng.uniform(0, min(1, 1.3 * top)), round(rng.uniform(0, top), 3)): both(k, e, c)
            b = br[rng.randrange(len(br))]; i = rng.randrange(len(b['T']))
            both(k, e, b['cl'][i]); both(k, e, b['cs'][i])
            if b['end'].get('a'): both(k, e, b['end']['a'][1])
    # zero range at every pure base and every congruent meeting point
    zero = []
    for k, s, e in sides:
        br = F['sys'][k][s]
        if not br: continue
        if 'T0' in br[0]: zero.append((k, e, 0.0))
        for b in br:
            if b['end']['kind'] == 'congruent': zero.append((k, e, b['end']['a'][1]))
    nz0 = len(calls)
    for k, e, c in zero: calls.append(dict(fn='scheil', args=[f'{k}|{e}', c])); expect.append(None); calls.append(dict(fn='at', args=[f'{k}|{e}', c])); expect.append(None)
    # ranking of every base at c_ref, and the dilute k
    nr0 = len(calls)
    for base in sorted({e for k in F['sys'] for e in k.split('-')}):
        calls.append(dict(fn='rank', args=[base, F['meta']['c_ref']])); expect.append(py_rank(F, base, F['meta']['c_ref']))
    # synthetic straight-line eutectic diagram: Tm 1000, liquidus slope -500 K per unit, k = 0.2, eutectic at C_E = 0.3 (850 K); closed form
    kk, Tm, m = 0.2, 1000.0, -500.0
    cl = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3]
    syn = dict(pair='X-Y', base='X', solute='Y', br=[dict(ph='S', dir='dn', T=[Tm + m * c for c in cl], cs=[kk * c for c in cl], cl=cl, k=[kk] * len(cl), T0=[Tm, 'extrap'], end=dict(kind='eutectic', T=840.0, fields=['S + Q'], q='Q'))])
    syn_cases = []
    for c0 in (0.02, 0.045, 0.1, 0.25):
        calls.append(dict(fn='scheil', args=[syn, c0])); expect.append(None); syn_cases.append((len(calls) - 1, c0, (0.3 / c0) ** (-1 / (1 - kk)), Tm + m * c0 - 850.0))
    one = dict(pair='X-Y', base='X', solute='Y', br=[dict(ph='S', dir='dn', T=[990.0, 980.0], cs=[0.1, 0.2], cl=[0.1, 0.2], k=[1, 1], T0=[1000.0, 'extrap'], end=dict(kind='solid', T=970.0, fields=['S']))])
    calls.append(dict(fn='scheil', args=[one, 0.15])); calls.append(dict(fn='at', args=[one, 0.15])); expect += [None, None]
    # synthetic: a k > 1 branch followed by a branch whose liquid outlasts the tie lines read (open end): the solidus has no lower value
    upd = dict(pair='X-Y', base='X', solute='Y', br=[dict(ph='S', dir='up', T=[1010.0, 1020.0], cs=[0.2, 0.4], cl=[0.1, 0.2], k=[2, 2], T0=[1000.0, 'extrap'], end=dict(kind='top')),
                                                     dict(ph='S', dir='dn', T=[1015.0, 1005.0], cs=[0.5, 0.6], cl=[0.7, 0.8], k=[0.71, 0.75], end=dict(kind='liquid', T=995.0, fields=['S + LIQUID'], lq=0.05))])
    calls.append(dict(fn='at', args=[upd, 0.15])); expect.append({k: v for k, v in py_at(upd['br'], 0.15).items() if k != 'j'})
    if expect[-1]['TS'] != [None, 1007.5]: raise SystemExit('the synthetic open-end case is not what it was built to be')
    return calls, expect, dict(zero=(nz0, len(zero)), rank0=nr0, syn=syn_cases, syn_side=syn, one=len(calls) - 3, c_alcu=c_alcu)


def check_arithmetic(calls, expect, info, res):
    bad = []
    for i, (c, e, r) in enumerate(zip(calls, expect, res)):
        if 'err' in r: bad.append(f'E error in {c["fn"]} {c["args"][0] if isinstance(c["args"][0], str) else "synthetic"}: {r["err"][:160]}'); continue
        if e is None: continue
        if not close(r['ok'], e, 2e-7): bad.append(f'E {c["fn"]} {c["args"]}: js {json.dumps(r["ok"])[:200]} py {json.dumps(e)[:200]}')
    z0, nz = info['zero']
    for q in range(nz):
        s = res[z0 + 2 * q].get('ok', {}); a = res[z0 + 2 * q + 1].get('ok', {})
        if s.get('status') != 'ok' or a.get('status') != 'ok' or abs(s['range'][0]) > 1e-9 or abs(s['range'][1]) > 1e-9 or abs(a['eq'][0]) > 1e-9 or a['eq'][1] is None or abs(a['eq'][1]) > 1e-9:
            bad.append(f'E zero range expected: {calls[z0 + 2 * q]["args"]} scheil {s.get("range")} equilibrium {a.get("eq")}')
    for i, c0, f_closed, rng in info['syn']:
        r = res[i].get('ok', {})
        if r.get('status') != 'ok' or abs(r['fL'] - f_closed) > 1e-9 or abs(r['range'][0] - rng) > 1e-7 or r['last'] != 'invariant': bad.append(f'E synthetic closed form c0={c0}: js {r.get("fL")} closed form {f_closed}; range {r.get("range")} vs {rng}')
        p = py_scheil(info['syn_side']['br'], c0)
        if abs(p['fL'] - f_closed) > 1e-9: bad.append(f'E synthetic closed form (python) c0={c0}: {p["fL"]} vs {f_closed}')
    r1, a1 = res[info['one']].get('ok', {}), res[info['one'] + 1].get('ok', {})
    if r1.get('range') != [0, 0] or a1.get('eq') != [0, 0]: bad.append(f'E k = 1 must give zero range: {r1.get("range")} {a1.get("eq")}')
    return bad


JS_MUT = [
    ('liquidus read on the solid column', "L = cross(p, 2, c)", "L = cross(p, 1, c)"),
    ('solidus read on the liquid column (k > 1)', "const S = cross(p, 1, c), t", "const S = cross(p, 2, c), t"),
    ('solidus at the first crossing only', "chain.forEach((x, i) => { if (x[3]) m = i })", "chain.forEach((x, i) => { if (x[3] && m === i - 1) m = i })"),
    ('solidus does not follow the next branch', "if (br[q].end.kind !== 'liquid') break", "break"),
    ('solidus bracket between branches', "if (n[2] !== a[2]) return [open ? null : n[0], a[0]]", "if (n[2] !== a[2]) return [open ? null : a[0], a[0]]"),
    ('liquid below an open end ignored', "E.lq != null && c >= E.lq", "E.lq != null && c >= 2"),
    ('k > 1: later tie lines with liquid ignored', "r.TS = solidusBelow(br, bi + 1, 0, c, [t, c, bi, false])", "r.TS = [t, t]"),
    ('solidus interpolation', "a[0] + (c - a[1]) / (n[1] - a[1]) * (n[0] - a[0])", "a[0] + (c - a[1]) / (n[1] + a[1]) * (n[0] - a[0])"),
    ('interpolation fraction', "(c - a) / (b - a)]", "(c - a) / (b + a)]"),
    ('solidus bracket ignores the invariant', "if (!n) return [E.kind === 'eutectic' || E.kind === 'solid' ? E.T : null, a[0]]", "if (!n) return [E.kind === 'eutectic' ? null : E.T, a[0]]"),
    ('equilibrium range from the low solidus', "r.eq = [TL - r.TS[1],", "r.eq = [TL - (r.TS[0] ?? r.TS[1]),"),
    ('closed form without the slope term', "Math.log(Db / Da) / (1 - m)", "Math.log(Db / Da)"),
    ('sign of the Scheil exponent', "fL: Math.exp(-I), range", "fL: Math.exp(I), range"),
    ('Scheil starts at the wrong solid composition', "let I = 0, a = c, sa = e.cs0", "let I = 0, a = c, sa = 0"),
    ('Scheil skips the first tie line', "for (let j = e.j + 1; j <= lastRow; j++)", "for (let j = e.j + 2; j <= lastRow; j++)"),
    ('k > 1 range to the wrong end', "range: [e.TL - b.T0[0], e.TL - b.T0[0]], Tend: b.T0[0]", "range: [b.T[b.T.length - 1] - e.TL, b.T[b.T.length - 1] - e.TL], Tend: b.T0[0]"),
    ('Scheil range upper bound', "b.end.kind === 'eutectic' || b.end.kind === 'solid' ? e.TL - b.end.T : null], ext", "b.end.kind === 'eutectic' || b.end.kind === 'solid' ? e.TL - p[lastRow][0] : null], ext"),
    ('Scheil range claimed through a liquid end', "b.end.kind === 'eutectic' || b.end.kind === 'solid' ? e.TL - b.end.T : null], ext", "b.end.T != null ? e.TL - b.end.T : null], ext"),
    ('extension factor', "g = (b.end.T - q1[0]) / (q1[0] - q0[0])", "g = (b.end.T - q1[0]) / (q0[0] - q1[0])"),
    ('extension not applied to the fraction', "fL: r.fL * Math.exp(-piece(q1[2], q1[1], cl, cs))", "fL: r.fL"),
    ('meeting point ignored', "if (br.end.a) p.push([br.end.a[0], br.end.a[1], br.end.a[1]])", "if (br.end.a) p.push([br.end.a[0], br.end.a[1], 0])"),
    ('pure base point dropped', "if (br.T0) p.push([br.T0[0], 0, 0])", "if (br.T0 && false) p.push([br.T0[0], 0, 0])"),
    ('k > 1 solidus on the wrong side', "solidusBelow(br, bi + 1, 0, c, [t, c, bi, false])", "solidusBelow(br, bi + 1, 0, c, [TL, c, bi, false])"),
    ('rank order reversed', "rows.sort((x, y) => y.v - x.v", "rows.sort((x, y) => x.v - y.v"),
    ('rank counts ties as wider', "rows.filter(x => x.v > r.v).length", "rows.filter(x => x.v >= r.v).length"),
    ('rank on the upper bound', "rows.push({ s: A === base ? B : A, v: e.eq[0] })", "rows.push({ s: A === base ? B : A, v: e.eq[1] ?? e.eq[0] })"),
    ('beyond and gap swapped', "status: c > hi ? 'beyond' : 'gap'", "status: c > hi ? 'gap' : 'beyond'"),
]


def data_mutations(F):
    ks = sorted(F['sys'])
    def find(pred):
        for k in ks:
            for s in 'AB':
                for bi, b in enumerate(F['sys'][k][s]):
                    if pred(b, bi): return k, s, bi
        raise RuntimeError('no branch for a mutation')
    def at(M, loc): return M['sys'][loc[0]][loc[1]][loc[2]]
    dn3 = find(lambda b, bi: b['dir'] == 'dn' and len(b['T']) >= 4 and bi == 0 and 'T0' in b)
    up3 = find(lambda b, bi: b['dir'] == 'up' and len(b['T']) >= 4)
    eut = find(lambda b, bi: b['end']['kind'] == 'eutectic' and len(b['T']) >= 3)
    con = find(lambda b, bi: b['end']['kind'] == 'congruent' and b['end']['a'][2] == 'extrap')
    pur = find(lambda b, bi: b['end']['kind'] == 'pure')
    liq = find(lambda b, bi: b['end']['kind'] == 'liquid' and bi == 0)
    two = find(lambda b, bi: bi == 1)
    def m_cs(M): at(M, dn3)['cs'][1] = round(at(M, dn3)['cs'][1] + 0.0004, 5); at(M, dn3)['k'][1] = round(at(M, dn3)['cs'][1] / at(M, dn3)['cl'][1], 4)
    def m_cl(M): at(M, dn3)['cl'][2] = round(at(M, dn3)['cl'][2] - 0.0004, 5); at(M, dn3)['k'][2] = round(at(M, dn3)['cs'][2] / at(M, dn3)['cl'][2], 4)
    def m_k(M): at(M, dn3)['k'][0] = round(at(M, dn3)['k'][0] + 0.001, 4)
    def m_drop(M):
        b = at(M, eut)
        for x in ('T', 'cs', 'cl', 'k'): b[x] = b[x][:-1]
    def m_extra(M):
        b = at(M, up3)
        for x in ('T', 'cs', 'cl', 'k'): b[x] = b[x][1:]
    def m_T0(M): at(M, dn3)['T0'][0] = round(at(M, dn3)['T0'][0] + 0.4, 1)
    def m_T0how(M): at(M, dn3)['T0'][1] = 'mid' if at(M, dn3)['T0'][1] != 'mid' else 'extrap'
    def m_kind(M): at(M, eut)['end']['kind'] = 'solid'
    def m_kind2(M): at(M, liq)['end']['kind'] = 'eutectic'; at(M, liq)['end']['q'] = 'X'
    def m_q(M): at(M, eut)['end']['q'] = at(M, eut)['ph']
    def m_endT(M): at(M, eut)['end']['T'] = round(at(M, eut)['end']['T'] - 17.8, 1)
    def m_lq(M): at(M, liq)['end']['lq'] = round((at(M, liq)['end']['lq'] or 0.5) + 0.01, 5)
    def m_fields(M): at(M, eut)['end']['fields'] = at(M, eut)['end']['fields'] + ['LIQUID']
    def m_a(M): at(M, con)['end']['a'][1] = round(at(M, con)['end']['a'][1] + 0.002, 5)
    def m_aT(M): at(M, pur)['end']['a'][0] = round(at(M, pur)['end']['a'][0] + 0.5, 1)
    def m_swap(M): k = dn3[0]; M['sys'][k]['A'], M['sys'][k]['B'] = M['sys'][k]['B'], M['sys'][k]['A']
    def m_ph(M): at(M, dn3)['ph'] = at(M, dn3)['ph'] + '_X'
    def m_dir(M): at(M, up3)['dir'] = 'dn'
    def m_rm(M): M['sys'][two[0]][two[1]] = M['sys'][two[0]][two[1]][:1]
    def m_rmsys(M): del M['sys'][ks[7]]
    def m_hom(M): M['meta']['hom_flag'] = 0.5
    def m_cref(M): M['meta']['c_ref'] = 0.02
    def m_shiftT(M): at(M, dn3)['T'] = [round(t + 17.8, 1) for t in at(M, dn3)['T']]
    return [('solid composition', m_cs), ('liquid composition', m_cl), ('k', m_k), ('last tie line dropped', m_drop), ('first tie line of an up branch dropped', m_extra), ('T0 shifted', m_T0), ('T0 method', m_T0how),
            ('eutectic relabelled', m_kind), ('liquid end relabelled eutectic', m_kind2), ('second solid renamed', m_q), ('end isotherm', m_endT), ('end fields', m_fields), ('lowest liquid composition of an open end', m_lq), ('congruent meeting composition', m_a), ('pure meeting temperature', m_aT),
            ('sides swapped', m_swap), ('solid renamed', m_ph), ('direction flipped', m_dir), ('second branch removed', m_rm), ('system removed', m_rmsys), ('creep flag changed', m_hom), ('reference composition changed', m_cref), ('branch moved one isotherm up', m_shiftT)]


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    nproc = int(args[0]) if args else 32
    F = json.load(open(DATA / 'freezing.json')); SOL = json.load(open(DATA / 'solubility.json')); WIN = json.load(open(DATA / 'windows.json'))
    PAIRS = json.load(open(DATA / 'pairs.json')); EL = json.load(open(DATA / 'elements.json'))
    src = (HERE / 'build_freezing.py').read_text()
    consts = dict(c_ref=float(re.search(r'^C_REF = ([0-9.]+)', src, re.M).group(1)), hom_flag=float(re.search(r'^HOM_FLAG = ([0-9.]+)', src, re.M).group(1)))
    keys = sorted(SOL['sys'])
    with Pool(nproc) as pool:
        R2 = dict(pool.map(rederive, keys, chunksize=4))
        G = dict(pool.map(grid_facts, [(k, F['sys'].get(k, {})) for k in keys], chunksize=4))
    bad, nb = check_data(F, SOL, WIN, PAIRS, R2, G, consts)
    ntie = sum(len(b["T"]) for v in F["sys"].values() for s in "AB" for b in v[s])
    print(f'A-C: {len(F["sys"])} systems, {nb} branches, {ntie} tie lines: {len(bad)} mismatches', flush=True)
    cases = column_cases(F, G)
    calls, expect, info = arithmetic_cases(F, EL)
    col_calls = [dict(fn='at', args=[f'{k}|{base}', min(1.0, max(0.0, G[k][side]['u'][q] + d))]) for k, side, base, q in cases for d in (0.0, -3e-4, 3e-4)]
    res = node(col_calls + calls)
    bd = check_columns(F, G, cases, res[:len(col_calls)]); print(f'D: {len(cases)} grid-column compositions: {len(bd)} mismatches', flush=True)
    be = check_arithmetic(calls, expect, info, res[len(col_calls):]); print(f'E: {len(calls)} calls of freezing.js against the numerical Python implementation: {len(be)} mismatches')
    bad += bd + be
    # the plan's acceptance case
    i0 = len(col_calls); a = res[i0]['ok']; s = res[i0 + 1]['ok']; b = F['sys']['Al-Cu']['A'][s['bi']]
    print(f'Al-4.5 wt.% Cu = {100 * info["c_alcu"]:.3f} at.% Cu: liquidus {a["TL"]:.1f} K, solidus between {a["TS"][0]} and {a["TS"][1]} K, equilibrium range {a["eq"][0]:.1f} to {a["eq"][1]:.1f} K; '
          f'Scheil ends at the {b["end"]["kind"]} ({b["ph"]} + {b["end"].get("q")}), range {s["range"][0]:.1f} to {s["range"][1]:.1f} K, liquid remaining (fraction of atoms) {s["fL"]:.4f} at {s["Tend"]} K '
          f'(liquid {100 * s["cL"]:.2f} at.% Cu) and {s["ext"]["fL"]:.4f} with the liquidus extended to {s["ext"]["T"]} K (liquid {100 * s["ext"]["cL"]:.2f} at.% Cu)')
    if b['end']['kind'] != 'eutectic' or s['last'] != 'invariant': bad.append('acceptance: Al-Cu does not end at a eutectic')
    for x in bad[:(400 if '--all' in sys.argv else 25)]: print('  ', x)
    if '--mutate' in sys.argv:
        ok = []
        for name, f in data_mutations(F):
            M = copy.deepcopy(F); f(M)
            G2 = dict(G); G2.update(dict(grid_facts((k, M['sys'].get(k, {}))) for k in keys if M['sys'].get(k) != F['sys'].get(k)))
            n = len(check_data(M, SOL, WIN, PAIRS, R2, G2, consts)[0]); print(f'  data mutation {name}: {"caught" if n else "NOT CAUGHT"} ({n})'); ok.append(n > 0)
        text = LIB.read_text()
        with tempfile.TemporaryDirectory() as td:
            for name, a, b2 in JS_MUT:
                if text.count(a) != 1: print(f'  code mutation {name}: PATTERN NOT FOUND ({text.count(a)})'); ok.append(False); continue
                mp = Path(td) / 'freezing.js'; mp.write_text(text.replace(a, b2))
                try:
                    r = node(col_calls + calls, mp)
                    n = len(check_columns(F, G, cases, r[:len(col_calls)])) + len(check_arithmetic(calls, expect, info, r[len(col_calls):]))
                except Exception as ex: n = 1
                print(f'  code mutation {name}: {"caught" if n else "NOT CAUGHT"} ({n})'); ok.append(n > 0)
        if bad or not all(ok): print('FAIL: mutation test' if not bad else f'FAIL: {len(bad)} mismatches'); sys.exit(1)
        json.dump(dict(status='PASS', mismatches=0, systems=len(F['sys']), branches=nb, tie_lines=ntie, grid_column_cases=len(cases), js_calls=len(calls), mutations=len(ok), mutations_caught=sum(ok), date=datetime.date.today().isoformat()), open(DATA / 'freezing_verify.json', 'w'), indent=1)
        print(f'PASS: zero mismatches; {len(ok)} of {len(ok)} mutations caught'); sys.exit(0)
    if bad: print(f'FAIL: {len(bad)} mismatches'); sys.exit(1)
    json.dump(dict(status='PASS', mismatches=0, systems=len(F['sys']), branches=nb, tie_lines=ntie, grid_column_cases=len(cases), js_calls=len(calls), date=datetime.date.today().isoformat()), open(DATA / 'freezing_verify.json', 'w'), indent=1)
    print('PASS: zero mismatches')
