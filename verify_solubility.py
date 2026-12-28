#!/usr/bin/env python3
"""verify_solubility.py -- zero-tolerance check of solubility.json.
Re-analyses every pycalphad vertex grid (referee3/grids_v21/*.npz, the grids the v2.1 labels are read from) with extract_labels.analyse() instead of
trusting the cached labels_v21_auto.json, and recomputes max solubility, melting onsets, intermediate phases,
the Miedema fields (paper code) and the size / electronegativity mismatch from pymatgen. Exit 1 on any mismatch.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_solubility.py [nproc]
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

def eq(a, b, tol):
    if a is None or b is None: return a is None and b is None
    return abs(a - b) <= tol

if __name__ == '__main__':
    S = json.load(open(HERE / 'public/data/solubility.json'))
    files = sorted(str(p) for p in (NC / 'referee3/grids_v21').glob('*.npz'))
    with Pool(int(sys.argv[1]) if len(sys.argv) > 1 else 32) as pool: res = dict(pool.map(one, files, chunksize=4))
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
    os.chdir(NC)
    import r2_common as R
    from pymatgen.core import Element
    D = R.Data(labels='data/processed/labels/phase_labels_970_v2.1.csv', compass='referee2/descriptors/features_compass_v9c.csv')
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
    print(f'solubility.json: {len(S["sys"])} systems re-analysed from the grids')
    json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), systems=len(S['sys']),
                   date=__import__('datetime').date.today().isoformat()), open(HERE / 'public/data/solubility_verify.json', 'w'), indent=1)
    if bad: print('FAIL', len(bad)); [print('  ', b) for b in bad[:30]]; sys.exit(1)
    print('PASS: zero mismatches')
