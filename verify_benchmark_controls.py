#!/usr/bin/env python3
"""verify_benchmark_controls.py -- re-reads referee2/rudra_out/r2_prim_v9c_ctl.json and r2_prim_v9c_icsd.json and checks the
'controls' and 'conditional' blocks of public/data/benchmark.json (delta, n, dyadic and cluster intervals, to 1e-4)."""
import json, sys, datetime
from pathlib import Path
HERE = Path(__file__).resolve().parent; RO = HERE.parent / 'referee2/rudra_out'
B = json.load(open(HERE / 'public/data/benchmark.json')); C = json.load(open(RO / 'r2_prim_v9c_ctl.json')); I = json.load(open(RO / 'r2_prim_v9c_icsd.json'))
bad = []; nval = 0
def cmp(tag, g, w):
    global nval
    if abs(g['delta'] - w['delta']) > 1e-4: bad.append(f'{tag} delta')
    for k, wk in (('dyadic', 'dyadic_ci95'), ('cluster', 'ci95')):
        ww = w.get(wk) or w.get('cluster_ci95')
        if ww is not None and (g[k] is None or any(abs(a - b) > 1e-4 for a, b in zip(g[k], ww))): bad.append(f'{tag} {k}')
    if w.get('n') is not None and g.get('n') != w['n']: bad.append(f'{tag} n')
    nval += 4
for k, v in C['controls'].items():
    if isinstance(v, dict) and 'delta' in v: cmp(f'controls/{k}', B['controls'][k], v)
src = {'MAGPIE + hull': I['controls']['hull gain'], 'MAGPIE + ICSD count': I['controls']['MAGPIE+n_icsd'],
       'MAGPIE + hull + ICSD count': I['controls']['hull gain given n_icsd'],
       'MAGPIE + hull, ICSD count = 0': I['strata']['n_icsd = 0']['hull_gain'], 'MAGPIE + hull, ICSD count > 0': I['strata']['n_icsd > 0']['hull_gain'],
       'MAGPIE + hull + MP/JARVIS count': I['mp_jarvis']['hull gain given n_entries(MP+JARVIS)']}
rows = B['conditional']['rows']
if [r[0] for r in rows] != list(src) or B['conditional']['n_covered'] != I['n_covered']: bad.append('conditional rows/n_covered')
for a, r, g in rows: cmp(f'conditional/{a}', g, src[a])
if abs(B['conditional']['icsd_eq_inter'] - I['frac_icsd_pos_eq_intermetallic']) > 1e-12: bad.append('icsd_eq_inter')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=nval, date=datetime.date.today().isoformat()),
          open(HERE / 'public/data/benchmark_controls_verify.json', 'w'), indent=1)
print(f'benchmark controls: {nval} values checked'); 
if bad: print('FAIL', bad); sys.exit(1)
print('PASS: zero mismatches')
