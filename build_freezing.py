#!/usr/bin/env python3
"""build_freezing.py -- liquidus, solidus and partition coefficient of the base-rich solid of every assessed side.

Writes public/data/freezing.json (a new file; solubility.json and windows.json are not touched):
  sys[pair] = {A: [branch, ...], B: [branch, ...]}     one list per base-solute side, compositions are the atomic
                                                       fraction of the solute (the other element), temperatures in K
  branch = {ph:  solid phase of the base that is in equilibrium with the liquid,
            dir: 'dn' the liquid is richer in solute than the solid (k < 1): the branch runs down in temperature from
                      the melting of the base end; 'up' the solid is richer (k > 1): it runs up from there,
            T, cs, cl, k: one entry per isotherm of the grid, ordered from the base end outward: temperature, solid
                      and liquid ends of the tie line, and k = cs / cl,
            T0:  (first branch of a side only) [T, how]: the point where liquidus and solidus meet at the pure base,
            end: what the grid shows where the branch stops (see END below)}
Read from the pycalphad vertex grids referee3/grids_v21 with extract_labels.load / cell (the same reading as
build_solubility.py); nothing is fitted. All later arithmetic (browser: src/lib/freezing.js) uses the rounded arrays.

Tie line of an isotherm (side coordinates, u = fraction of the solute, cells scanned from the base end):
  dn: the base end is solid. The first cell that holds a liquid vertex must hold a solid vertex below it; the nearest
      one is the solid end (cs) and the liquid vertex the liquid end (cl). The solid must be a phase name that the base
      end itself shows at some temperature in this system. A cell without a computed equilibrium before that cell: no tie line.
      A column between cs and cl computed as liquid alone (the grid contradicts the tie line): no tie line.
  up: the lowest vertex of the base end is liquid. The first cell that is not one liquid vertex must hold exactly
      that liquid (cl) and one solid above it (cs), same condition on the name; an empty cell: no tie line.
Branches of a side:
  0. Let iS be the highest isotherm with a solid base end. The base must melt on the grid: the lowest vertex of the base
     end on the next isotherm is a liquid. Otherwise (the base sublimes at 1 bar, or the grid ends) the side has no branch.
  1. If on that next isotherm the first cell that is not one liquid vertex holds the phase of the base end at iS, the
     solute raises the melting point there. If that cell is an up tie line and the phase is single-phase at iS out to
     at least its cs (the end of the single-phase field at iS: the lowest vertex of the first cell that is not
     single-phase if that vertex is the phase, else the last single-phase cell), the first branch is an up branch and runs up while the tie
     line continues with the same solid. dn branches found from iS as in 2 (the far side of a congruent maximum) are
     added after it, without a T0; they are also without a T0 when the up tie line is not resolved by the grid.
  2. Otherwise, if a dn tie line exists at iS whose solid is the phase of the base end, the first branch starts there
     and runs down while the next isotherm has a dn tie line of the same solid whose liquid end lies inside the liquid
     field of the isotherm above ([cl, hi], hi = far edge of the liquid field). A jump of the liquid out of that field
     (a monotectic) or a change of solid ends the branch.
  3. After a dn branch that ends with liquid still present on the next isotherm, a further dn branch starts there if
     that isotherm has a dn tie line with a liquid end not below the last one (delta ferrite, then austenite, in Fe-X).
T0 (pure base): the liquidus through the two tie lines nearest the base end, extended linearly to u = 0 and kept
  inside the melting bracket of the grid (between iS and the isotherm above it): how = 'extrap'. With one tie line,
  or when the extension leaves the bracket: the nearer bracket limit ('clamp') or the middle of the bracket ('mid').
END of a dn branch, read on the next isotherm below its last tie line (T = that isotherm) in the cells between the
last cs and the far edge of the liquid field of the last isotherm (hi, at least cl):
  eutectic   no liquid there, and the cell at cl holds the branch solid and one other solid (q)
  solid      no liquid there, anything else (fields listed)
  liquid     liquid is still present (peritectic, monotectic, change of solid): fields listed
             lq (liquid and unread ends): the smallest composition, over every isotherm from T down and every cell that
             holds a liquid there, of the lowest vertex of that cell: an alloy below lq meets no liquid again
  unread     a cell there holds no computed equilibrium, so nothing is concluded
  pure       the liquid field of the last isotherm reaches the pure solute and the next isotherm is single-phase:
             a = [T, 1]: liquidus through the last two tie lines extended to u = 1, kept inside the bracket
  congruent  the liquid field of the last isotherm is closed on its far side by the same solid and the next isotherm
             is single-phase: a = [T, c]: where the two liquidus edges, each extended linearly from the last two
             isotherms, meet (kept inside the bracket of temperature and between the two edges)
  floor      the branch reaches the bottom of the grid
END of an up branch: {kind: 'top'} (cooling runs toward the pure base, so nothing is read there).
Run: CUDA_VISIBLE_DEVICES="" /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_freezing.py [nproc]   (from compass-app/)
"""
import json, sys, os, datetime
from multiprocessing import Pool
from pathlib import Path

HERE = Path(__file__).resolve().parent; NC = HERE.parent
sys.path.insert(0, str(NC / 'referee2'))
DATA = HERE / 'public/data'
GRIDS = NC / 'referee3/grids_v21'
# conventions of the site (not material properties); the page reads them from meta and says so
C_REF = 0.01          # composition at which the solute finder lists a freezing range before the user changes it
HOM_FLAG = 0.4        # homologous temperature above which the thread flags "creep regime: not computed"

r5 = lambda v: round(float(v), 5)
r1 = lambda v: round(float(v), 1)


def liquid(p):
    u = p.upper()
    return (u.startswith('LIQUID') or 'LIQ' in u or u == 'ION') and not u.startswith('GAS')


def side_rows(pair, side):
    """T (below the all-fluid cap), grid compositions u and the cells of every isotherm in side coordinates"""
    import extract_labels as X
    f = str(GRIDS / f'{pair}.npz')
    T, x, ph, Xv, NP = X.load(f)
    NT, NX = ph.shape[:2]
    C = [[X.cell(ph, Xv, NP, ti, xi) for xi in range(NX)] for ti in range(NT)]
    icap = NT
    for ti in range(NT):
        if all(c and all(X.is_fluid(p) for p, _ in c) for c in C[ti]): icap = ti; break
    cap = X.cell(ph, Xv, NP, icap, 0 if side == 'A' else NX - 1) if icap < NT else None     # base end of the first all-fluid isotherm
    C = C[:icap]; T = [float(t) for t in T[:icap]]
    if side == 'A': return T, [float(v) for v in x], C, cap
    return T, [1 - float(v) for v in x[::-1]], [[sorted(((p, 1 - xb) for p, xb in c), key=lambda t: t[1]) for c in row[::-1]] for row in C], cap and sorted(((p, 1 - xb) for p, xb in cap), key=lambda t: t[1])


def tie_dn(row):
    """(solid, cs, cl, index of the cell) of the first liquid-holding cell, if a solid vertex lies below its liquid"""
    if not row[0] or liquid(row[0][0][0]): return None
    for k, c in enumerate(row):
        if not c: return None
        L = [v for p, v in c if liquid(p)]
        if not L: continue
        cl = min(L)
        S = [(v, p) for p, v in c if not liquid(p) and v < cl]
        if not S: return None
        cs, p = max(S)
        # the grid contradicts itself if a column inside the tie line is computed as liquid alone: no tie line
        if any(len(d) == 1 and liquid(d[0][0]) and d[0][1] < cl - 1e-6 for d in row[k + 1:]): return None
        return p, cs, cl, k
    return None


def far_edge(row, k, solid):
    """far edge of the liquid field that starts at the tie-line cell k: (hi, what closes it)"""
    j = k
    def inside(c):          # a cell of the tie-line field (solid below one liquid vertex) or of the liquid field itself
        L = [v for p, v in c if liquid(p)]
        return len(L) == 1 and all(liquid(p) or (p == solid and v < L[0]) for p, v in c)
    while j < len(row) and inside(row[j]): j += 1
    seen = [v for c in row[k:j] for p, v in c if liquid(p)]
    if j >= len(row): return 1.0, 'end'
    L = sorted(v for p, v in row[j] if liquid(p))
    if not L: return max(seen), None
    S = sorted((v, p) for p, v in row[j] if not liquid(p) and v > L[0])
    return L[0], (S[0][1] if len(row[j]) == 2 and S else None)


def tie_up(row):
    if not row[0] or not liquid(row[0][0][0]): return None
    k = 0
    while k < len(row) and len(row[k]) == 1 and liquid(row[k][0][0]): k += 1
    if k >= len(row) or not row[k]: return None
    c = row[k]
    L = [v for p, v in c if liquid(p)]; S = [(v, p) for p, v in c if not liquid(p)]
    if len(c) != 2 or len(L) != 1 or S[0][0] <= L[0]: return None
    return S[0][1], S[0][0], L[0], k


def clampT(t, lo, hi):
    return (t, 'extrap') if lo <= t <= hi else (min(max(t, lo), hi), 'clamp')


def span_cells(u, row, a, b):
    """cells of one isotherm whose grid composition lies in [a, b]; the nearest cell to b when none does"""
    idx = [i for i, v in enumerate(u) if a <= v <= b]
    if not idx: idx = [min(range(len(u)), key=lambda i: abs(u[i] - b))]
    return idx


def trace_dn(T, u, C, i_top, first_solid, own, cl_min):
    """one dn branch starting at isotherm i_top (None when there is none)"""
    t = tie_dn(C[i_top])
    if not t or t[0] not in own or (first_solid is not None and t[0] != first_solid) or t[2] < cl_min: return None
    solid = t[0]; rows = []; i = i_top; far = None
    while True:
        hi, far = far_edge(C[i], t[3], solid)
        rows.append((i, t[1], t[2], hi, far))
        if i == 0: break
        n = tie_dn(C[i - 1])
        if not n or n[0] != solid or not (t[2] <= n[2] <= hi): break
        i -= 1; t = n
    i_e, cs_e, cl_e, hi_e, far_e = rows[-1]
    if i_e == 0: return solid, rows, dict(kind='floor')
    j = i_e - 1; below = C[j]
    top = max(cl_e, hi_e)
    idx = span_cells(u, below, cs_e, top)
    fields = []
    for q in idx:
        name = ' + '.join(p for p, _ in below[q])
        if name and name not in fields: fields.append(name)
    liq = any(liquid(p) for q in idx for p, _ in below[q])
    one = all(len(below[q]) == 1 and below[q][0][0] == below[idx[0]][0][0] for q in idx) and not liq
    end = dict(T=r1(T[j]), fields=fields)
    low = [min(v for _, v in c) for i in range(j + 1) for c in C[i] if any(liquid(p) for p, _ in c)]
    lq = r5(min(low)) if low else None
    if any(not below[q] for q in idx): return solid, rows, dict(kind='unread', T=r1(T[j]), fields=fields, lq=lq)
    if liq: end['kind'] = 'liquid'; end['lq'] = lq
    elif one and far_e == 'end':
        end['kind'] = 'pure'
        if len(rows) >= 2 and rows[-1][2] > rows[-2][2]:
            tt, how = clampT(T[i_e] + (1 - cl_e) * (T[i_e] - T[rows[-2][0]]) / (cl_e - rows[-2][2]), T[j], T[i_e])
        else: tt, how = 0.5 * (T[j] + T[i_e]), 'mid'
        end['a'] = [r1(tt), 1.0, how]
    elif one and far_e == solid:
        end['kind'] = 'congruent'
        tt = cc = None; how = 'mid'
        if len(rows) >= 2 and rows[-2][4] == solid:
            dT = T[i_e] - T[rows[-2][0]]
            sa = (cl_e - rows[-2][2]) / dT; sb = (hi_e - rows[-2][3]) / dT
            if sb - sa > 0:
                tt = T[i_e] - (hi_e - cl_e) / (sb - sa); cc = cl_e + sa * (tt - T[i_e]); how = 'extrap'
                if not (T[j] <= tt <= T[i_e] and cl_e <= cc <= hi_e): tt = cc = None; how = 'mid'
        if tt is None: tt, cc = 0.5 * (T[j] + T[i_e]), 0.5 * (cl_e + hi_e)
        end['a'] = [r1(tt), r5(cc), how]
    else:
        q = min(idx, key=lambda i: abs(u[i] - cl_e)); names = [p for p, _ in below[q]]
        if len(names) == 2 and solid in names and names[0] != names[1] or (len(names) == 2 and names[0] == names[1] == solid):
            end['kind'] = 'eutectic'; end['q'] = names[1] if names[0] == solid else names[0]
        else: end['kind'] = 'solid'
    return solid, rows, end


def side_branches(T, u, C, cap):
    NT = len(T)
    own = {row[0][0][0] for row in C if row[0] and not liquid(row[0][0][0]) and not row[0][0][0].upper().startswith('GAS')}
    solid_rows = [i for i in range(NT) if C[i][0] and C[i][0][0][0] in own]
    if not solid_rows: return []
    iS = max(solid_rows); pa = C[iS][0][0][0]
    nxt_end = C[iS + 1][0] if iS + 1 < NT else cap
    if not nxt_end or not liquid(nxt_end[0][0]): return []          # the base end does not melt into a liquid on the grid
    Thi = T[iS + 1] if iS + 1 < NT else T[iS] + (T[1] - T[0])
    out = []
    # does the solute raise the melting point at the base end? (first cell beyond the liquid on the next isotherm holds the base solid)
    up_like = False; t = None
    if iS + 1 < NT:
        k = 0
        while k < len(C[iS + 1]) and len(C[iS + 1][k]) == 1 and liquid(C[iS + 1][k][0][0]): k += 1
        up_like = k < len(C[iS + 1]) and any(p == pa for p, _ in C[iS + 1][k])
        t = tie_up(C[iS + 1])
    if up_like and t and t[0] == pa:
        k = 0
        while k < len(C[iS]) and len(C[iS][k]) == 1 and C[iS][k][0][0] == pa: k += 1
        first = min(C[iS][k], key=lambda pv: pv[1]) if k < len(C[iS]) and C[iS][k] else None
        extent = 1.0 if k >= len(C[iS]) else first[1] if first and first[0] == pa else u[k - 1] if k > 0 else 0.0
        if extent >= t[1]:
            rows = []; i = iS + 1
            while i < NT:
                n = tie_up(C[i])
                if not n or n[0] != pa: break
                rows.append((i, n[1], n[2])); i += 1
            d = dict(ph=pa, dir='up', T=[r1(T[i]) for i, *_ in rows], cs=[r5(r[1]) for r in rows], cl=[r5(r[2]) for r in rows])
            if len(rows) >= 2 and rows[1][2] > rows[0][2]:
                t0, how = clampT(T[iS + 1] - rows[0][2] * (T[rows[1][0]] - T[iS + 1]) / (rows[1][2] - rows[0][2]), T[iS], T[iS + 1])
            else: t0, how = 0.5 * (T[iS] + T[iS + 1]), 'mid'
            d['T0'] = [r1(t0), how]; d['end'] = dict(kind='top'); out.append(d)
    b = trace_dn(T, u, C, iS, pa, own, 0.0)
    while b:
        solid, rows, end = b
        d = dict(ph=solid, dir='dn', T=[r1(T[i]) for i, *_ in rows], cs=[r5(r[1]) for r in rows], cl=[r5(r[2]) for r in rows])
        if not out and not up_like:
            if len(rows) >= 2 and rows[1][2] > rows[0][2]:
                t0, how = clampT(T[iS] + rows[0][2] * (T[iS] - T[rows[1][0]]) / (rows[1][2] - rows[0][2]), T[iS], Thi)
            else: t0, how = 0.5 * (T[iS] + Thi), 'mid'
            d['T0'] = [r1(t0), how]
        d['end'] = end; out.append(d)
        nxt = rows[-1][0] - 1
        b = trace_dn(T, u, C, nxt, None, own, rows[-1][2]) if end['kind'] == 'liquid' and nxt >= 0 else None
    return out


def one(pair):
    out = {}
    for side in 'AB':
        T, u, C, cap = side_rows(pair, side)
        br = side_branches(T, u, C, cap)
        for b in br: b['k'] = [round(s / l, 4) if l > 0 else None for s, l in zip(b['cs'], b['cl'])]
        out[side] = br
    return pair, out


if __name__ == '__main__':
    os.chdir(NC)
    PAIRS = json.load(open(DATA / 'pairs.json'))
    todo = [p['pair'] for p in PAIRS if (GRIDS / f"{p['pair']}.npz").exists()]
    with Pool(int(sys.argv[1]) if len(sys.argv) > 1 else 32) as pool:
        res = dict(pool.map(one, todo, chunksize=4))
    SOL = json.load(open(DATA / 'solubility.json'))['sys']
    res = {k: v for k, v in res.items() if k in SOL}
    kinds, n_first, how = {}, 0, {}
    for v in res.values():
        for side in 'AB':
            br = v[side]
            n_first += bool(br)
            if br and 'T0' in br[0]: how[br[0]['T0'][1]] = how.get(br[0]['T0'][1], 0) + 1
            for i, b in enumerate(br):
                key = ('first ' if i == 0 else 'further ') + b['dir'] + ' ' + b['end']['kind']
                kinds[key] = kinds.get(key, 0) + 1
    meta = dict(built=datetime.date.today().isoformat(), n=len(res), n_sides=2 * len(res), n_sides_with_branch=n_first, branches_by_end=dict(sorted(kinds.items())), T0_by_how=how,
                source='pycalphad vertex grids referee3/grids_v21 (the grids of the v2.1 labels): 17.8 K in temperature, 0.67 at.% in composition; compositions are tie-line vertex values',
                c_ref=C_REF, hom_flag=HOM_FLAG,
                conventions={'c_ref': 'composition (atomic fraction of the solute) at which the solute finder lists freezing ranges until the user changes it: a convention of this site',
                             'hom_flag': 'homologous temperature (service temperature / solidus, both in kelvin) above which the design thread shows a creep flag: a screening convention of this site, not a material property and not a creep calculation'},
                definitions={'branch': 'ph = solid of the base in equilibrium with the liquid; dir dn = liquid richer in solute than the solid (k < 1), up = solid richer (k > 1); T, cs, cl, k per isotherm from the base end outward (K, atomic fraction of the solute in solid and liquid, k = cs / cl)',
                             'lq': 'liquid and unread ends: smallest composition at which the grid holds liquid on any isotherm from end.T down (lowest vertex of every liquid-holding cell); an alloy below it meets no liquid again',
                             'T0': '[T, how] (first branch of a side, unless the melting of the base end is not resolved): where liquidus and solidus meet at the pure base: liquidus through the two tie lines nearest the base end extended to zero solute (extrap), kept inside the melting bracket of the grid (clamp), or the middle of that bracket when only one tie line exists (mid)',
                             'end': 'kind = eutectic (no liquid on the next isotherm, T, where the cell at the last liquid composition holds the branch solid and the solid q), solid (no liquid there, other fields), liquid (liquid still present there: peritectic, monotectic or change of solid), '
                                    'unread (a cell of the next isotherm holds no computed equilibrium), pure (the branch runs to the pure solute; a = [T, 1, how]), congruent (the liquid field closes on the same solid; a = [T, c, how] where the two liquidus edges extended linearly meet), floor (bottom of the grid), top (end of an up branch); fields = phase fields of the next isotherm between the last solid and liquid compositions'},
                limits='Binary equilibrium of one assessment. The invariant that ends a branch lies between two isotherms (17.8 K apart), so temperatures and liquid compositions there are brackets. Only the liquidus of the solid of the base is read: a composition whose first solid is another phase is not covered.')
    json.dump(dict(meta=meta, sys=res), open(DATA / 'freezing.json', 'w'), separators=(',', ':'))
    print('freezing.json:', len(res), 'systems;', n_first, 'of', 2 * len(res), 'sides with a branch;', dict(sorted(kinds.items())), how, f'{(DATA / "freezing.json").stat().st_size / 1e6:.2f} MB')
