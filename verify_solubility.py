#!/usr/bin/env python3
"""verify_solubility.py -- zero-tolerance check of solubility.json.
Re-analyses every pycalphad vertex grid (referee3/grids_v21/*.npz, the grids the v2.1 labels are read from) with extract_labels.analyse() instead of
trusting the cached labels_v21_auto.json, and recomputes max solubility, melting onsets, intermediate phases,
the Miedema fields (paper code) and the size / electronegativity mismatch from pymatgen. Exit 1 on any mismatch.

The branch classification (segA / segB: terminal phase, kind, partner, partner type of every isotherm) is re-derived by a
second route that shares no code with the builder: from the served field maps public/phasegrid/<pair>.json (written by
build_phase.py), reading the first runs of every isotherm from each end. Kinds, phase names and partner names must agree
exactly. The compositions themselves are checked against the grids (5e-6) by the first part; the field map keeps the
vertices of the middle cell of a run to 1e-3, so its value is compared within 2e-3 and the points where the tie line
is not constant along the run (unconverged low-temperature cells, degenerate vertices) are counted and printed, not failed. Every isotherm must be covered by exactly one run and carry a value if
and only if its kind is a boundary (v, t, g, l, u).

--mutate: each listed perturbation of solubility.json (in memory) must make the check fail.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_solubility.py [nproc] [--mutate]
"""
import json, sys, os, math, warnings
from pathlib import Path
from multiprocessing import Pool
import numpy as np
warnings.filterwarnings('ignore')
HERE = Path(__file__).resolve().parent; NC = HERE.parent
sys.path.insert(0, str(NC / 'referee2'))

def one(f):
    import extract_labels as X
    a = X.analyse(f); return Path(f).stem, a

FLUID = lambda p: p.upper().startswith('LIQUID') or p.upper().startswith('GAS') or 'LIQ' in p.upper() or p.upper() == 'ION'


def kinds_from_fieldmap(pair, n, inter):
    """(phase, kind, partner, partner type, s, n_vertices) per isotherm and side from public/phasegrid/<pair>.json"""
    g = json.load(open(HERE / 'public/phasegrid' / f'{pair}.json'))
    rows = []
    for runs in g['rows'][:n]:
        rows.append([(g['fields'][r[0]].split(' + ') if g['fields'][r[0]] else [], [v / 1000 for v in r[2:]]) for r in runs])
    first = lambda row, side: row[0] if side == 'A' else row[-1]
    term = {sd: [None if not first(row, sd)[0] or FLUID(first(row, sd)[0][0 if sd == 'A' else -1]) else first(row, sd)[0][0 if sd == 'A' else -1] for row in rows] for sd in 'AB'}
    solution = {p for sd in 'AB' for p in term[sd] if p}
    out = {}
    for sd in 'AB':
        own = {p for p in term[sd] if p}; res = []
        for ti, row in enumerate(rows):
            pa = term[sd][ti]
            if all(len(nm) == 1 and nm[0] in solution and not nm[0].endswith('#ORD') for nm, _ in row):
                res.append((pa, 'c' if len(row) == 1 else 'x', None, None, None, 0)); continue
            if pa is None: res.append((None, 'm', None, None, None, 0)); continue
            seq = row if sd == 'A' else row[::-1]
            nm, xv = seq[1] if seq[0][0] == [pa] and len(seq) > 1 else seq[0]
            if pa not in nm: res.append((pa, 'u', ' + '.join(nm) or None, None, None, 0)); continue
            u = [(p, v if sd == 'A' else 1 - v) for p, v in zip(nm, xv)]
            sv = min(v for p, v in u if p == pa)
            rest = sorted(((v, p) for p, v in u if not (p == pa and v == sv)), key=lambda t: (t[0] < sv, abs(t[0] - sv)))
            pp = rest[0][1]
            kind = 'l' if FLUID(pp) else 'g' if pp == pa else 't' if pp in own else 'v'
            ty = 'liq' if kind == 'l' else 'same' if kind == 'g' else 'ord' if pp.endswith('#ORD') else 'int' if pp in inter else 'sol'
            res.append((pa, kind, pp, ty, sv, len(nm)))
        out[sd] = res
    return out


NOTES = []


def check_segments(S):
    bad = []; BK = 'vtglu'; NOTES.clear()
    for k, v in S['sys'].items():
        n = len(v['T'])
        try: ref = kinds_from_fieldmap(k, n, set(v['inter']))
        except Exception as e: bad.append(f'{k}: field map unreadable ({e})'); continue
        for sd in 'AB':
            seg = v.get('seg' + sd); s = v['s' + sd]
            if not isinstance(seg, list): bad.append(f'{k} seg{sd} missing'); continue
            got = [None] * n; ok = True; nxt = 0
            for r in seg:
                if len(r) != 6 or r[0] != nxt or r[1] < r[0] or r[1] >= n: ok = False; break
                for i in range(r[0], r[1] + 1): got[i] = tuple(r[2:])
                nxt = r[1] + 1
            if not ok or nxt != n: bad.append(f'{k} seg{sd}: runs do not cover every isotherm once'); continue
            if any(seg[i][2:] == seg[i + 1][2:] for i in range(len(seg) - 1)): bad.append(f'{k} seg{sd}: adjacent runs not merged')
            for i in range(n):
                pa, kind, pp, ty = got[i]; r = ref[sd][i]
                if kind not in S['meta']['kinds']: bad.append(f'{k} {sd} T[{i}]: unknown kind {kind}'); continue
                if (s[i] is None) != (kind not in BK): bad.append(f'{k} {sd} T[{i}]: value / kind inconsistent ({kind}, {s[i]})')
                if (pa, kind, pp, ty) != r[:4]:
                    # a three-vertex cell at an invariant: the field map keeps the middle cell of the run, whose nearest partner can differ
                    if not (r[5] >= 3 and kind in BK and r[1] in BK and pa == r[0]): bad.append(f'{k} {sd} T[{i}]: {(pa, kind, pp, ty)} != field map {r[:4]}')
                elif kind in 'vtgl' and r[5] == 2 and abs(s[i] - r[4]) > 2e-3: NOTES.append(f'{k} {sd} T[{i}]: s {s[i]} vs field map {r[4]}')
    return bad


def eq(a, b, tol):
    if a is None or b is None: return a is None and b is None
    return abs(a - b) <= tol

def check(S, res, D, Element):
    bad = []
    for k, v in S['sys'].items():
        a = res.get(k)
        if a is None: bad.append(f'{k}: no grid'); continue
        T = np.array(a['T'])
        if len(T) != len(v['T']) or np.abs(T - np.array(v['T'])).max() > 0.051: bad.append(f'{k} T'); continue
        for key in ('sA', 'sB'):
            ref = [None if not math.isfinite(x) else x for x in a[key]]
            if any(not eq(x, y, 5.1e-6) for x, y in zip(v[key], ref)): bad.append(f'{k} {key}')
        for key, s in (('maxA', 'sA'), ('maxB', 'sB')):
            arr = np.array(a[s], float)
            ref = None if not np.isfinite(arr).any() else [float(np.nanmax(arr)), float(T[int(np.nanargmax(arr))])]
            got = v[key]
            if (ref is None) != (got is None) or (ref and (abs(got[0] - ref[0]) > 5.1e-6 or abs(got[1] - ref[1]) > 0.051)): bad.append(f'{k} {key}')
        if abs(v['TmA'] - a['TmA']) > 0.051 or abs(v['TmB'] - a['TmB']) > 0.051: bad.append(f'{k} Tm')
        if v['inter'] != a['inter'] or v['iso'] != (len(a['iso_T']) > 0): bad.append(f'{k} inter/iso')
    for i, p in enumerate(D.df['pair']):
        v = S['sys'].get(p)
        if v is None: continue
        for j, key, tol in ((2, 'dH_mie', 0.0051), (0, 'dphi_mie', 5.1e-4), (1, 'dnws13_mie', 5.1e-4)):
            x = D.XMIE[i, j]
            if not eq(v[key], None if not np.isfinite(x) else float(x), tol): bad.append(f'{p} {key}')
    for k, v in S['sys'].items():
        A, B = k.split('-'); rA, rB = Element(A).metallic_radius, Element(B).metallic_radius
        XA, XB = Element(A).X, Element(B).X
        ok_r = rA and rB and not (math.isnan(rA) or math.isnan(rB))
        if not eq(v['dr_A'], abs(rA - rB) / rA * 100 if ok_r else None, 0.0051): bad.append(f'{k} dr_A')
        ok_x = not (math.isnan(XA) or math.isnan(XB))
        if not eq(v['dX'], abs(XA - XB) if ok_x else None, 0.0051): bad.append(f'{k} dX')
    return bad + check_segments(S)


if __name__ == '__main__':
    S = json.load(open(HERE / 'public/data/solubility.json'))
    files = sorted(str(p) for p in (NC / 'referee3/grids_v21').glob('*.npz'))
    with Pool(int(sys.argv[1]) if len(sys.argv) > 1 else 32) as pool: res = dict(pool.map(one, files, chunksize=4))
    os.chdir(NC)
    import r2_common as R
    from pymatgen.core import Element
    D = R.Data(labels='data/processed/labels/phase_labels_970_v2.1.csv', compass='referee2/descriptors/features_compass_v9c.csv')
    bad = check(S, res, D, Element)
    notes = list(NOTES)
    nseg = sum(len(v['seg' + sd]) for v in S['sys'].values() for sd in 'AB')
    if '--mutate' in sys.argv:
        import copy
        def mut(name, f):
            M = copy.deepcopy(S); f(M); n = len(check(M, res, D, Element)); print(f'  mutation {name}: {"caught" if n else "NOT CAUGHT"} ({n})'); return n > 0
        seg0 = lambda M, k, sd: M['sys'][k]['seg' + sd]
        def kind(M): seg0(M, 'Cu-Ni', 'A')[0][3] = 'v'                      # miscibility gap relabelled as a solvus
        def partner(M): seg0(M, 'Al-Cu', 'A')[0][4] = 'AL3CU4_LT'
        def ptype(M): seg0(M, 'Al-Mg', 'A')[0][5] = 'ord'
        def phase(M): seg0(M, 'Fe-Ni', 'A')[0][2] = 'FCC'
        def shift(M): seg0(M, 'Al-Si', 'A')[0][1] += 1; seg0(M, 'Al-Si', 'A')[1][0] += 1   # solvus run swallows the first solidus isotherm
        def drop(M): del seg0(M, 'Fe-Ni', 'B')[1]
        def cont(M): seg0(M, 'Ag-Au', 'A')[0][3] = 'x'
        def sval(M): M['sys']['Al-Cu']['sA'][20] += 0.004
        def mxa(M): M['sys']['Fe-Ni']['maxA'][0] = 0.99
        muts = [mut(f.__name__, f) for f in (kind, partner, ptype, phase, shift, drop, cont, sval, mxa)]
        if bad or not all(muts): print('FAIL: mutation test'); sys.exit(1)
        print(f'PASS: {len(muts)} of {len(muts)} mutations caught; unmutated file has zero mismatches'); sys.exit(0)
    print(f'solubility.json: {len(S["sys"])} systems re-analysed from the grids; {nseg} classified runs re-derived from the served field maps')
    json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), systems=len(S['sys']), segments=nseg, fieldmap_tieline_not_constant=len(notes),
                   date=__import__('datetime').date.today().isoformat()), open(HERE / 'public/data/solubility_verify.json', 'w'), indent=1)
    if notes: print(f'note: {len(notes)} boundary points where the field map (middle cell of the run) and the boundary cell differ by more than 2e-3:'); [print('  ', b) for b in notes[:20]]
    if bad: print('FAIL', len(bad)); [print('  ', b) for b in bad[:30]]; sys.exit(1)
    print('PASS: zero mismatches')
