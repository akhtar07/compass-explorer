#!/usr/bin/env python3
"""verify_windows.py -- independent check of public/data/windows.json (written by build_solubility.py).

Shares no code with the builder and does not import extract_labels: the raw pycalphad arrays (phase names, X, NP of
referee3/grids_v21/*.npz) are read directly.

A. Scope: one entry per assessed system and side, none for any unassessed pair, arrays aligned with solubility.json,
   a partner composition exactly where the branch kind has a partner (v, t, g, l).
B. Tie lines against the raw grid (every boundary point of every system): the served pair (s, partner composition)
   must be two vertices of one grid cell of that isotherm, with the stored phase names, and where the cell holds
   only those two phases the stored phase amounts NP must satisfy the lever rule at the cell composition (2e-3).
   NP is not used by the builder, so this is an independent quantity.
C. Every derived number (per-phase maxima, continuous ranges, the reference block: limit at Tref, cmax, drop, lever
   fraction, c_half window; the one-system phase-name flag) recomputed from the served curves by a second
   implementation (array operations instead of the builder's loops). Tolerance 2e-5 in composition, 0.11 K.
D. The windows against the raw grid: for every side with a c_half window, the single-phase rows of the two grid
   columns that bracket c_half must agree with the served interval within one isotherm step; for the reference cases
   (compositions on a grid column) the interval edges, the first liquid and the lever fraction (against NP of the two
   neighbouring isotherms) are checked directly.
--mutate: every listed perturbation of windows.json (in memory) must be caught.

Run: CUDA_VISIBLE_DEVICES="" /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_windows.py [nproc] [--mutate]
"""
import json, sys, copy, datetime
from pathlib import Path
from multiprocessing import Pool
import numpy as np

HERE = Path(__file__).resolve().parent; NC = HERE.parent
GRIDS = NC / 'referee3/grids_v21'
DATA = HERE / 'public/data'
BK = 'vtglu'; PK = 'vtgl'
NPMIN = 1e-4
fluid = lambda p: p.upper().startswith('LIQUID') or p.upper().startswith('GAS') or 'LIQ' in p.upper() or p.upper() == 'ION'


def raw(pair):
    z = np.load(GRIDS / f'{pair}.npz', allow_pickle=False)
    ph = np.char.strip((z['phase_c'] if 'phase_c' in z.files else z['phase']).astype(str))
    return z['T'], z['x'], ph, z['X'].astype(float), z['NP'].astype(float)


def verts(ph, X, NP, ti, xi):
    """[(name, x, amount)] of the vertices present in one cell"""
    return [(str(p), float(x), float(n)) for p, x, n in zip(ph[ti, xi], X[ti, xi], NP[ti, xi]) if p and p != 'nan' and np.isfinite(n) and n > NPMIN]


def expand(seg, n):
    a = [(None, None, None, None)] * n
    for i0, i1, p, k, q, t in seg:
        for i in range(i0, i1 + 1): a[i] = (p, k, q, t)
    return a


def single_rows(ph, X, NP, col, name, NT):
    """isotherm indices at which the cell of one grid column holds the one phase `name` only"""
    out = []
    for ti in range(NT):
        v = verts(ph, X, NP, ti, col)
        if v and all(p == name for p, _, _ in v) and max(x for _, x, _ in v) - min(x for _, x, _ in v) < 0.01: out.append(ti)
    return out


def grid_checks(args):
    """B and D for one system"""
    pair, S, Wp, checks = args
    bad = []; n_tie = n_lever = n_win = 0
    T, x, ph, X, NP = raw(pair)
    NT = len(S['T']); NX = len(x); dT = float(T[1] - T[0])
    if np.abs(T[:NT] - np.array(S['T'])).max() > 0.051: return [f'{pair}: temperature axis'], 0, 0, 0
    for sd in 'AB':
        info = expand(S['seg' + sd], NT); s = S['s' + sd]; xp = Wp[sd]['xp']
        cv = (lambda v: v) if sd == 'A' else (lambda v: 1 - v)
        for ti in range(NT):
            pa, kind, pp, ty = info[ti]
            if kind not in PK: continue
            xs, xq = cv(s[ti]), cv(xp[ti]); found = False
            for xi in (range(NX) if sd == 'A' else range(NX - 1, -1, -1)):
                v = verts(ph, X, NP, ti, xi)
                a = [t for t in v if t[0] == pa and abs(t[1] - xs) < 2e-5]
                b = [t for t in v if t[0] == pp and abs(t[1] - xq) < 2e-5 and t not in a[:1]]
                if not a or not b: continue
                found = True; n_tie += 1
                ga = sum(t[2] for t in v if t[0] == pa and abs(t[1] - xs) < 0.01); gb = sum(t[2] for t in v if t[0] == pp and abs(t[1] - xq) < 0.01)
                two = all((t[0] == pa and abs(t[1] - xs) < 0.01) or (t[0] == pp and abs(t[1] - xq) < 0.01) for t in v)
                if two and abs(xq - xs) > 0.02:
                    n_lever += 1
                    if abs(gb / (ga + gb) - (float(x[xi]) - xs) / (xq - xs)) > 2e-3:
                        bad.append(f'{pair} {sd} T[{ti}]: lever rule {gb / (ga + gb):.4f} (NP) vs {(float(x[xi]) - xs) / (xq - xs):.4f} (s, xp)')
                break
            if not found: bad.append(f'{pair} {sd} T[{ti}]: no grid cell holds {pa} at {xs:.5f} with {pp} at {xq:.5f}')
        # D: the c_half window between the two bracketing grid columns
        ref = Wp[sd].get('ref') or {}
        if 'win' in ref:
            lo, hi, klo, khi = ref['win']; c0 = ref['c_half']; xc = cv(c0)
            j = int(np.searchsorted(x, xc))
            cols = (j - 1, j) if sd == 'A' else (j, j - 1)          # (nearer the base, richer in solute)
            if 0 <= min(cols) and max(cols) < NX:
                near, far = (single_rows(ph, X, NP, c, ref['ph'], NT) for c in cols)
                blk = lambda rows: [i for i in rows if lo - dT - 0.2 <= T[i] <= hi + dT + 0.2]
                near, far = blk(near), blk(far); n_win += 1
                if not near: bad.append(f'{pair} {sd}: c_half window {ref["win"]}: the grid column nearer the base is never single-phase {ref["ph"]} there')
                else:
                    if klo in BK and not (T[near[0]] - dT - 0.2 <= lo): bad.append(f'{pair} {sd}: window starts at {lo}, but the nearer column is two-phase until {T[near[0]]:.1f}')
                    if khi in BK and not (hi <= T[near[-1]] + dT + 0.2): bad.append(f'{pair} {sd}: window ends at {hi}, but the nearer column is single-phase only to {T[near[-1]]:.1f}')
                if far:
                    # one isotherm of slack: where the boundary jumps between two isotherms (an invariant, or the terminal phase
                    # re-appearing beyond an ordered island or a gap) the richer column can be single-phase one row early
                    if klo in BK and not (lo <= T[far[0]] + dT + 0.2): bad.append(f'{pair} {sd}: window starts at {lo}, but the richer column is already single-phase at {T[far[0]]:.1f}')
                    if khi in BK and not (T[far[-1]] - 0.2 <= hi): bad.append(f'{pair} {sd}: window ends at {hi}, but the richer column is still single-phase at {T[far[-1]]:.1f}')
    for c in checks:
        sd, col = c['side'], c['col']
        if abs((float(x[col]) if sd == 'A' else 1 - float(x[col])) - c['c0']) > 6e-6: bad.append(f'check {pair}: c0 is not grid column {col}')
        tl = next((round(float(T[ti]), 1) for ti in range(len(T)) if any(fluid(p) for p, _, _ in verts(ph, X, NP, ti, col))), None)
        if tl != c['Tliq']: bad.append(f'check {pair}: first liquid {c["Tliq"]} vs grid {tl}')
        rows = single_rows(ph, X, NP, col, c['phase'], NT)
        for lo, hi, klo, khi in c['iv']:
            blk = [i for i in rows if lo - 0.2 <= T[i] <= hi + 0.2]
            if not blk: bad.append(f'check {pair}: no single-phase row inside {lo}-{hi}'); continue
            if klo in BK and not (T[blk[0]] - dT - 0.2 <= lo <= T[blk[0]] + 0.2): bad.append(f'check {pair}: interval starts {lo}, grid first single-phase row {T[blk[0]]:.1f}')
            if khi in BK and not (T[blk[-1]] - 0.2 <= hi <= T[blk[-1]] + dT + 0.2): bad.append(f'check {pair}: interval ends {hi}, grid last single-phase row {T[blk[-1]]:.1f}')
            # the row below the interval may be single-phase in the grid only if it misses the boundary by less than the grid's own tie-line accuracy (1e-3)
            if klo in BK and blk[0] > 0 and (blk[0] - 1) in rows and abs(c['c0'] - S['s' + sd][blk[0] - 1]) > 1e-3: bad.append(f'check {pair}: grid single-phase below the interval')
        if c['f'] is not None:
            i = int(np.searchsorted(T[:NT], c['Ta'], side='right')) - 1; fr = []
            for ti in (i, i + 1):
                v = verts(ph, X, NP, ti, col); tot = sum(t[2] for t in v)
                fr.append(sum(t[2] for t in v if t[0] == c['partner']) / tot)
            if not (min(fr) - 2e-3 <= c['f'] <= max(fr) + 2e-3): bad.append(f'check {pair}: lever fraction {c["f"]} outside the NP of the two isotherms {fr}')
        elif c['state'] == 'single phase':
            i = int(np.searchsorted(T[:NT], c['Ta'], side='right')) - 1
            if i not in rows: bad.append(f'check {pair}: grid is not single-phase {c["phase"]} at T[{i}]')
    return bad, n_tie, n_lever, n_win


# ---------------------------------------------------------------- C: second implementation of the derived numbers
def crossing(Ta, sa, Tb, sb, c0):
    return Ta + (c0 - sa) * (Tb - Ta) / (sb - sa)


def field_intervals(T, s, kd, i0, i1, c0):
    n = len(T)
    inside = np.array([(kd[i] == 'c') or (kd[i] in BK and s[i] >= c0) for i in range(i0, i1 + 1)], bool)
    if not inside.any(): return []
    d = np.diff(np.concatenate([[0], inside.astype(int), [0]]))
    starts = np.where(d == 1)[0] + i0; ends = np.where(d == -1)[0] + i0 - 1
    def beyond(i): return ('floor' if i < 0 else 'top') if (i < 0 or i >= n) else (kd[i] if kd[i] in ('m', 'x') else 'ph')
    out = []
    for a, b in zip(starts, ends):
        a, b = int(a), int(b)
        if a == i0: lo, klo = T[a], beyond(a - 1)
        else:
            klo = kd[a - 1]
            lo = crossing(T[a], s[a], T[a - 1], s[a - 1], c0) if (kd[a] in BK and kd[a - 1] in BK and s[a] != s[a - 1]) else T[a]
        if b == i1: hi, khi = T[b], beyond(b + 1)
        else:
            khi = kd[b + 1]
            hi = crossing(T[b], s[b], T[b + 1], s[b + 1], c0) if (kd[b] in BK and kd[b + 1] in BK and s[b] != s[b + 1]) else T[b]
        out.append([lo, hi, klo, khi])
    return out


def at_T(T, s, info, xp, Tq):
    if Tq < T[0] or Tq > T[-1]: return None
    i = int(np.searchsorted(T, Tq, side='right')) - 1
    p, k, q, t = info[i]
    if i + 1 < len(T) and k in BK and info[i + 1][:3] == (p, k, q) and xp[i] is not None and xp[i + 1] is not None:
        return i, p, k, float(np.interp(Tq, [T[i], T[i + 1]], [s[i], s[i + 1]])), q, t, float(np.interp(Tq, [T[i], T[i + 1]], [xp[i], xp[i + 1]]))
    return i, p, k, s[i], q, t, xp[i]


def side_numbers(T, s, seg, xp, Tmel):
    n = len(T); info = expand(seg, n); kd = [a[1] for a in info]; ph = [a[0] for a in info]
    Tref = round(0.5 * Tmel, 1); out = dict(Tref=Tref, phases=[])
    bounds = [i for i in range(n) if ph[i] is not None and (i == 0 or ph[i - 1] != ph[i])]
    runs = []
    for i0 in bounds:
        i1 = i0
        while i1 + 1 < n and ph[i1 + 1] == ph[i0]: i1 += 1
        runs.append((i0, i1))
        r = dict(ph=ph[i0], T=[T[i0], T[i1]], max={})
        for k in BK:
            idx = [i for i in range(i0, i1 + 1) if kd[i] == k]
            if idx:
                top = max(s[i] for i in idx); m = min(i for i in idx if s[i] == top)
                r['max'][k] = [s[m], T[m], info[m][2], info[m][3]]
        cs = [T[i] for i in range(i0, i1 + 1) if kd[i] == 'c']
        if cs: r['cont'] = [cs[0], cs[-1]]
        out['phases'].append(r)
    L = at_T(T, s, info, xp, Tref)
    if L is None or L[1] is None: return out
    i, p, k, sv, q, t, xv = L
    i0, i1 = next(r for r in runs if r[0] <= i <= r[1])
    ref = dict(ph=p, kind=k, s=sv, partner=q, ptype=t, xp=xv)
    # solvus branch holding Tref: grow outwards from the isotherm at or below Tref while the points stay solvus points
    vi = []
    if k == 'v' and kd[i] == 'v':
        vi = [i]
        for step in (-1, 1):
            j = i + step
            while i0 <= j <= i1 and kd[j] == 'v': vi.append(j); j += step
        vi.sort()
    if vi:
        top = max(s[j] for j in vi); m = min(j for j in vi if s[j] == top)
        ref['cmax'] = [s[m], T[m]]
        if T[m] > Tref:
            ref['drop'] = s[m] - sv
            ref['f'] = (s[m] - sv) / (xv - sv) if (xv is not None and sv < s[m] < xv) else None
            c0 = round(0.5 * s[m], 5); ref['c_half'] = c0
            iv = field_intervals(T, s, kd, i0, i1, c0)
            above = [v for v in iv if v[1] > Tref]
            if above: ref['win'] = above[0]
    out['ref'] = ref
    return out


def close(a, b, tol):
    if a is None or b is None: return a is None and b is None
    if isinstance(a, str) or isinstance(b, str): return a == b
    return abs(a - b) <= tol


def cmp_side(tag, got, ref, bad):
    if not close(got.get('Tref'), ref['Tref'], 0.051): bad.append(f'{tag} Tref')
    gp = got.get('phases', [])
    if len(gp) != len(ref['phases']): bad.append(f'{tag} phases: {len(gp)} runs, expected {len(ref["phases"])}'); return
    for g, r in zip(gp, ref['phases']):
        if g.get('ph') != r['ph'] or not all(close(a, b, 0.051) for a, b in zip(g.get('T', [None, None]), r['T'])): bad.append(f'{tag} phase run {r["ph"]}')
        if set(g.get('max', {})) != set(r['max']): bad.append(f'{tag} {r["ph"]} max kinds'); continue
        for k, v in r['max'].items():
            w = g['max'][k]
            if not (close(w[0], v[0], 2e-5) and close(w[1], v[1], 0.051) and w[2] == v[2] and w[3] == v[3]): bad.append(f'{tag} {r["ph"]} max[{k}] {w} != {v}')
        if ('cont' in g) != ('cont' in r) or ('cont' in r and not all(close(a, b, 0.051) for a, b in zip(g['cont'], r['cont']))): bad.append(f'{tag} {r["ph"]} cont')
    if ('ref' in got) != ('ref' in ref): bad.append(f'{tag} ref presence'); return
    if 'ref' not in ref: return
    g, r = got['ref'], ref['ref']
    if set(g) != set(r): bad.append(f'{tag} ref keys {sorted(g)} != {sorted(r)}'); return
    for k in ('ph', 'kind', 'partner', 'ptype'):
        if g[k] != r[k]: bad.append(f'{tag} ref.{k} {g[k]} != {r[k]}')
    for k in ('s', 'xp', 'drop', 'f', 'c_half'):
        if k in r and not close(g[k], r[k], 2e-5): bad.append(f'{tag} ref.{k} {g[k]} != {r[k]}')
    if 'cmax' in r and not (close(g['cmax'][0], r['cmax'][0], 2e-5) and close(g['cmax'][1], r['cmax'][1], 0.051)): bad.append(f'{tag} ref.cmax')
    if 'win' in r and not (close(g['win'][0], r['win'][0], 0.11) and close(g['win'][1], r['win'][1], 0.11) and g['win'][2:] == r['win'][2:]): bad.append(f'{tag} ref.win {g["win"]} != {r["win"]}')


def numbers(S, W, EL, PAIRS, UN):
    bad = []
    sysS, sysW = S['sys'], W['sys']
    if set(sysW) != set(sysS): bad.append(f'systems differ from solubility.json: {sorted(set(sysW) ^ set(sysS))[:5]}')
    known = {p['pair'] for p in PAIRS}
    for k in sysW:
        if k not in known: bad.append(f'{k}: not an assessed system')
        if k in UN['pairs'] or '-'.join(k.split('-')[::-1]) in UN['pairs']: bad.append(f'{k}: a window for an unassessed pair')
    seen, nsys = {}, {}
    for k, v in sysS.items():
        for sd, e in zip('AB', k.split('-')):
            nsys[e] = nsys.get(e, 0) + 1
            for r in v['seg' + sd]:
                if r[2]: seen.setdefault((e, r[2]), set()).add(k)
    for k, w in sysW.items():
        if k not in sysS: continue
        v = sysS[k]; T = v['T']
        for sd, e in zip('AB', k.split('-')):
            tag = f'{k} {sd}'; g = w.get(sd)
            if not isinstance(g, dict) or len(g.get('xp', [])) != len(T): bad.append(f'{tag}: xp not aligned'); continue
            info = expand(v['seg' + sd], len(T))
            if any((g['xp'][i] is not None) != (info[i][1] in PK) for i in range(len(T))): bad.append(f'{tag}: partner composition present / absent against the kind')
            if any(g['xp'][i] is not None and not (0 <= g['xp'][i] <= 1.00001) for i in range(len(T))): bad.append(f'{tag}: partner composition out of range')
            ref = side_numbers(T, v['s' + sd], v['seg' + sd], g['xp'], float(EL[e]['MAGPIE_MeltingT']))
            cmp_side(tag, g, ref, bad)
            for gp in g.get('phases', []):
                solo = nsys[e] >= 3 and len(seen.get((e, gp.get('ph')), ())) == 1
                if bool(gp.get('solo')) != solo: bad.append(f'{tag} {gp.get("ph")}: one-system flag')
    # reference cases (second implementation; the grid comparison is in grid_checks)
    for c in W['check']:
        v = sysS[c['pair']]; T = v['T']; sd = c['side']; s = v['s' + sd]; xp = sysW[c['pair']][sd]['xp']
        info = expand(v['seg' + sd], len(T)); kd = [a[1] for a in info]; ph = [a[0] for a in info]
        L = at_T(T, s, info, xp, c['Ta']); i, p, k, sv, q, t, xv = L
        i0 = i
        while i0 > 0 and ph[i0 - 1] == p: i0 -= 1
        i1 = i
        while i1 + 1 < len(T) and ph[i1 + 1] == p: i1 += 1
        iv = field_intervals(T, s, kd, i0, i1, c['c0'])
        if len(iv) != len(c['iv']) or any(not (close(a[0], b[0], 2e-3) and close(a[1], b[1], 2e-3) and a[2:] == b[2:]) for a, b in zip(iv, c['iv'])): bad.append(f'check {c["pair"]}: intervals {c["iv"]} != {iv}')
        st = 'no solid terminal phase' if k == 'm' else 'single phase' if k == 'c' else 'unresolved' if k == 'x' else 'single phase' if c['c0'] <= sv else \
            'beyond the single-phase field' if (k == 'u' or xv is None) else 'beyond the first two-phase field' if c['c0'] >= xv else 'two phase'
        f = (c['c0'] - sv) / (xv - sv) if st == 'two phase' else None
        if st != c['state'] or p != c['phase'] or q != c['partner'] or not close(c['s'], sv, 2e-6) or not close(c['f'], f, 2e-6): bad.append(f'check {c["pair"]}: state / lever')
    return bad


def run_all(S, W, EL, PAIRS, UN, nproc, grid=True):
    bad = numbers(S, W, EL, PAIRS, UN); tot = [0, 0, 0]
    if grid:
        jobs = [(k, S['sys'][k], W['sys'][k], [c for c in W['check'] if c['pair'] == k]) for k in W['sys'] if k in S['sys'] and (GRIDS / f'{k}.npz').exists()]
        if len(jobs) != len(W['sys']): bad.append('a system has no grid')
        with Pool(nproc) as pool:
            for b, a1, a2, a3 in pool.imap_unordered(grid_checks, jobs, chunksize=4):
                bad += b; tot[0] += a1; tot[1] += a2; tot[2] += a3
    return bad, tot


if __name__ == '__main__':
    nproc = next((int(a) for a in sys.argv[1:] if a.isdigit()), 32)
    S = json.load(open(DATA / 'solubility.json')); W = json.load(open(DATA / 'windows.json'))
    EL = json.load(open(DATA / 'elements.json')); PAIRS = json.load(open(DATA / 'pairs.json')); UN = json.load(open(DATA / 'unassessed.json'))
    bad, tot = run_all(S, W, EL, PAIRS, UN, nproc)
    nref = sum('ref' in w[sd] for w in W['sys'].values() for sd in 'AB')
    print(f'windows.json: {len(W["sys"])} systems, {2 * len(W["sys"])} sides; {tot[0]} tie lines found in the raw grid, {tot[1]} lever-rule checks against NP, '
          f'{nref} reference blocks recomputed, {tot[2]} c_half windows bracketed by grid columns, {len(W["check"])} reference cases')
    if '--mutate' in sys.argv:
        def mut(name, f, grid):
            M = copy.deepcopy(W); f(M); n = len(run_all(S, M, EL, PAIRS, UN, nproc, grid)[0]); print(f'  mutation {name}: {"caught" if n else "NOT CAUGHT"} ({n})'); return n > 0
        sd = lambda M, k, s: M['sys'][k][s]
        def xp_value(M): a = sd(M, 'Al-Cu', 'A')['xp']; a[5] = round(a[5] + 0.004, 5)
        def xp_swap(M): a = sd(M, 'Be-Cu', 'B')['xp']; a[10], a[40] = a[40], a[10]
        def ref_s(M): sd(M, 'Al-Mg', 'A')['ref']['s'] += 0.001
        def ref_drop(M): sd(M, 'Al-Cu', 'A')['ref']['drop'] = 0.025
        def ref_f(M): sd(M, 'Al-Ni', 'B')['ref']['f'] *= 1.01
        def ref_partner(M): sd(M, 'Al-Si', 'A')['ref']['partner'] = 'HCP'
        def win_T(M): sd(M, 'Al-Cu', 'A')['ref']['win'][0] += 25
        def win_kind(M): sd(M, 'Al-Mg', 'A')['ref']['win'][3] = 'm'
        def cmax(M): sd(M, 'Cu-Ni', 'A')['ref']['cmax'] = [0.53399, 601.3]            # the gap edge passed off as a solvus maximum
        def phase_max(M): sd(M, 'Fe-Ni', 'A')['phases'][0]['max']['t'][0] = 0.5
        def cont(M): del sd(M, 'Ag-Au', 'A')['phases'][0]['cont']
        def tref(M): sd(M, 'Al-Zn', 'A')['Tref'] = 500.0
        def unassessed(M): M['sys'][next(iter(UN['pairs']))] = copy.deepcopy(M['sys']['Al-Cu'])
        def check_f(M): M['check'][0]['f'] += 0.003
        def check_iv(M): M['check'][1]['iv'][0][0] -= 30
        def check_liq(M): M['check'][2]['Tliq'] = 886.6
        fast = (ref_s, ref_drop, ref_f, ref_partner, win_T, win_kind, cmax, phase_max, cont, tref, unassessed, check_f, check_iv)
        res = [mut(f.__name__, f, False) for f in fast] + [mut(f.__name__, f, True) for f in (xp_value, xp_swap, check_liq)]
        if bad or not all(res): print('FAIL: mutation test'); [print('  ', b) for b in bad[:10]]; sys.exit(1)
        print(f'PASS: {len(res)} of {len(res)} mutations caught; unmutated file has zero mismatches'); sys.exit(0)
    json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), systems=len(W['sys']), tie_lines=tot[0], lever_checks=tot[1], reference_blocks=nref,
                   windows_bracketed=tot[2], reference_cases=len(W['check']), date=datetime.date.today().isoformat()), open(DATA / 'windows_verify.json', 'w'), indent=1)
    if bad: print('FAIL', len(bad)); [print('  ', b) for b in bad[:40]]; sys.exit(1)
    print('PASS: zero mismatches')
