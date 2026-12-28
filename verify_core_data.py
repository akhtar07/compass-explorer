#!/usr/bin/env python3
"""verify_core_data.py -- zero-tolerance check of pairs.json / benchmark.json / attribution.json / notes.json against the
source files they are built from: labels v2.1 (+ variants), D9-D12 (referee2/descriptors/bonding_d912_v2.csv), set macro-F1
(r2_prim_v9c_sets.json), ladder (ladder_v2.1.json), MAGPIE attribution (r2_magpie_shap_v2.1.json), COMPASS-9 SHAP
(r2_prim_v9c_shaplofo_shap_oof.npy vs the grouped means in r2_prim_v9c_shaplofo.json). Exit 1 on any mismatch."""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
HERE = Path(__file__).resolve().parent; H = HERE.parent; RD = H / 'referee2'; RO = RD / 'rudra_out'; DATA = HERE / 'public/data'
J = lambda p: json.load(open(p)); C = ['isomorphous', 'partial', 'immiscible', 'intermetallic']; bad = []
L = H / 'data/processed/labels'
P = {p['pair']: p for p in J(DATA / 'pairs.json')}
lab = lambda r: [c for c in C if int(r[f'y_{c}'])]
V = {'truth': 'phase_labels_970_v2.1.csv', 'thr1': 'phase_labels_970_v2.1_thr1.csv', 'thr5': 'phase_labels_970_v2.1_thr5.csv',
     'thr10': 'phase_labels_970_v2.1_thr10.csv', 'halfTm': 'phase_labels_970_v2.1_halfTm.csv', 'v2.0': 'phase_labels_970_v2.0.csv',
     'v1.1': 'phase_labels_970_v1.1.csv', 'v1.0': 'phase_labels_970.csv'}
for k, f in V.items():
    T = pd.read_csv(L / f).set_index('pair')
    assert len(T) == 970 and set(T.index) == set(P), f
    for p, r in T.iterrows():
        got = P[p]['truth'] if k == 'truth' else P[p]['labels_alt'].get(k)
        if sorted(got or []) != sorted(lab(r)): bad.append(f'{p} {k}')
    if k == 'truth':
        for p, r in T.iterrows():
            if P[p]['label_source'] != r.label_source: bad.append(f'{p} label_source')
B = pd.read_csv(RD / 'descriptors/bonding_d912_v2.csv').set_index('pair')
for p, s in P.items():
    for k, c in zip(['D9', 'D10', 'D11', 'D12'], ['D9_icohp_gm', 'D10_icohp_dif', 'D11_icobi_gm', 'D12_icobi_dif']):
        ref = B.loc[p, c] if p in B.index else None
        got = s['D'].get(k)
        if (ref is None or not np.isfinite(ref)) != (got is None) or (got is not None and abs(got - ref) > 5.1e-5): bad.append(f'{p} {k}')
bm = J(DATA / 'benchmark.json'); S = J(RO / 'r2_prim_v9c_sets.json')
assert S['labels'].endswith('v2.1.csv')
for s in bm['sets']:
    if abs(s['macro'] - S['sets'][s['key']]['macro']) > 5.1e-5: bad.append(f"set {s['key']}")
# paired differences: the 3-dp value the page shows equals the 3-dp value of the paper's result file (rounded once)
for k, p in bm['paired'].items():
    ref = S['paired'][k]
    if f"{p['delta']:.3f}" != f"{ref['delta']:.3f}": bad.append(f'paired {k} delta')
    for a, b in [('cluster', 'ci95'), ('dyadic', 'dyadic_ci95')]:
        if p.get(a) is not None and [f'{v:.3f}' for v in p[a]] != [f'{v:.3f}' for v in ref[b]]: bad.append(f'paired {k} {a}')
LA = J(RO / 'ladder_v2.1.json')
assert len(bm['descriptor_ladder']) == len(LA), (len(bm['descriptor_ladder']), len(LA))
for r in bm['descriptor_ladder']:
    for m in ['COMPASS-9', 'COMPASS-9+hull']:
        if abs(r[m][0] - LA[r['v']][m]['avg_mean']) > 5.1e-5 or abs(r[m][1] - LA[r['v']][m]['avg_sd']) > 5.1e-5: bad.append(f"ladder {r['v']} {m}")
for k, d in bm['label_variants'].items():
    if 'primary' in k:
        for m, v in d.items():
            if abs(v - S['sets'][m]['macro']) > 5.1e-5: bad.append(f'variant {k} {m}')
A = J(DATA / 'attribution.json'); MS = J(RD / 'r2_magpie_shap_v2.1.json')
if A['magpie']['rank_all'] != MS['rank_all'][:12]: bad.append('magpie rank')
SH = np.load(RO / 'r2_prim_v9c_shaplofo_shap_oof.npy'); SL = J(RO / 'r2_prim_v9c_shaplofo.json')
assert SL['labels'].endswith('v2.1.csv')
for i, c in enumerate(C):
    for j, (f, v) in enumerate(SL['shap_oof']['per_feature'][c].items()):
        if abs(np.abs(SH[:, i, j]).mean() - v) > 1e-9: bad.append(f'shap array {c} {f}')
idx = {p: i for i, p in enumerate(pd.read_csv(L / V['truth']).query("el_A != 'Am' and el_B != 'Am'").pair)}
for p, i in list(idx.items())[::50]:
    if np.abs(np.array(A['pairs'][p]) - SH[i].round(3)).max() > 1e-9: bad.append(f'shap pair {p}')
RI = J(H / 'referee3/r3_labels.json')['info']   # reading temperature drawn on each phase diagram
for p in P:
    g = J(HERE / 'public/phasegrid' / f'{p}.json')
    if abs(g['T_read'] - RI[p]['T_read']) > 0.051: bad.append(f'{p} T_read')
# per-element LOBSTER values on the periodic table: exactly the paper's 38 (bonding_validation.json, Table S11)
_bv = J(H / 'bonding_validation.json'); BVe = {e: v for e, v in _bv['per_element'].items() if e not in _bv['inhomogeneous_first_shell']}; ELs = J(DATA / 'elements.json')
for e, v in ELs.items():
    if (v.get('ICOHP'), v.get('ICOBI')) != ((BVe[e]['icohp'], BVe[e]['icobi']) if e in BVe else (None, None)): bad.append(f'{e} ICOHP/ICOBI')
M = J(DATA / 'meta.json')
if not M['labels'].startswith('v2.1'): bad.append('meta labels')
print(f'pairs.json: {len(P)} systems x {len(V)} label readings; D9-D12 on {len(B)} systems; {len(bm["sets"])} sets; '
      f'{len(LA)} ladder rungs; attribution')
print('FAIL', len(bad), bad[:20]) if bad else print('PASS: zero mismatches')
sys.exit(1 if bad else 0)
