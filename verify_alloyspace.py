#!/usr/bin/env python3
"""verify_alloyspace.py -- recomputes every field of alloyspace.json and every row of mpcomp.json with a separate code
path (pandas group-bys, regex phase grouping, subset test by set inclusion instead of combinations), and checks the
Materials Project raw file hash. Exit 1 on any mismatch."""
import json, re, sys, hashlib, datetime
from pathlib import Path
import pandas as pd
HERE = Path(__file__).resolve().parent; D = HERE / 'public/data'; H = HERE.parent
EL77 = frozenset(json.load(open(H / 'data/element_set.json'))['elements'])
A = json.load(open(D / 'alloyspace.json')); C = json.load(open(D / 'mpcomp.json')); bad = []
FMP = H / A['meta']['mp']['file']
if hashlib.sha256(FMP.read_bytes()).hexdigest() != A['meta']['mp']['sha256']: bad.append('mp sha')
if A['meta']['mp']['db_version'] not in (H / 'data/raw/mp/_harvest_n2to6.log').read_text(): bad.append('db_version')


def grp(src, ph):
    if not isinstance(ph, str) or not ph: return 'NR'
    if src == 'M': return {'FCC_SS': 'FCC', 'BCC_SS': 'BCC', 'FCC_PLUS_BCC': 'FB', 'Im': 'IM'}[ph]
    if re.search(r'(^|\+)\s*(B2|L12|Laves|Sec\.)\s*(\+|$)', ph): return 'IM'
    toks = sorted(t.strip() for t in ph.split('+'))
    return {('FCC',): 'FCC', ('BCC',): 'BCC', ('BCC', 'FCC'): 'FB'}.get(tuple(toks), 'O')


LIC = json.load(open(H / 'data/raw/mp/license_n2to6.json'))
if set(LIC) != {d['material_id'] for d in json.load(open(FMP))} or set(LIC.values()) != {'BY-C'}: bad.append('mp licence')
ck = lambda c: ';'.join(f'{e}:{c[e]:.4f}' for e in sorted(c))
want = {}
m = pd.DataFrame(json.load(open(D / 'mpea.json'))['rows'])
m = m[m.c.map(len) >= 3].copy(); m['ck'] = m.c.map(ck); m['g'] = [grp(s, p) for s, p in zip(m.s, m.ph)]
m['mech'] = m[['HV', 'YS', 'UTS']].notna().any(axis=1)
for k, d in m.groupby('k'):
    w = want.setdefault(k, {}); w['m_rows'] = len(d); w['m_comps'] = d.ck.nunique()
    w['m_ph'] = {g: x.ck.nunique() for g, x in d.groupby('g')}
    if d.mech.sum(): w['m_mech'] = int(d.mech.sum())
b = pd.DataFrame(json.load(open(D / 'bmg.json'))['rows']); b = b[b.c.map(len) >= 3].copy(); b['ck'] = b.c.map(ck)
for k, d in b.groupby('k'):
    w = want.setdefault(k, {}); w['g_rows'] = len(d); w['g_comps'] = d.ck.nunique()
    if d.Dmax.notna().any(): w['g_dmax'] = float(d.Dmax.max())
for k, v in json.load(open(D / 'expt.json'))['hfm'].items(): want.setdefault(k, {})['k_n'] = len(v)
mp = pd.DataFrame(json.load(open(FMP))); mp['cs'] = mp.elements.map(lambda e: '-'.join(sorted(e)))
for k, d in mp[mp.nelements >= 3].groupby('cs'):
    w = want.setdefault(k, {}); w['mp_n'] = len(d)
    if d.is_stable.sum(): w['mp_st'] = int(d.is_stable.sum())
st = mp[mp.is_stable]; stsets = [(frozenset(e), n) for e, n in zip(st.elements, st.nelements)]
for k, w in want.items():
    E = frozenset(k.split('-')); w['n'] = len(E); sub = {}
    for e, n in stsets:
        if e <= E: sub[str(n)] = sub.get(str(n), 0) + 1
    if sub: w['mp_sub'] = dict(sorted(sub.items()))
    if E - EL77: w['mp_out'] = sorted(E - EL77)
got = A['sys']
if any(k.split('-') != sorted(k.split('-')) for k in want): bad.append('unsorted system key')
if set(got) != set(want): bad.append(f'systems {len(set(got) ^ set(want))} differ')
for k in set(got) & set(want):
    if got[k] != want[k]: bad.append(f'{k}: {got[k]} vs {want[k]}')
meas = [w for w in want.values() if {'m_rows', 'g_rows', 'k_n'} & set(w)]
if A['meta']['n_measured'] != len(meas) or A['meta']['n_systems'] != len(want): bad.append('meta counts')
for n in range(2, 7):
    if A['meta']['mp']['n_by_n'][str(n)] != int((mp.nelements == n).sum()): bad.append(f'mp n {n}')
    if A['meta']['mp']['n_stable_by_n'][str(n)] != int(((mp.nelements == n) & mp.is_stable).sum()): bad.append(f'mp st {n}')
# compact MP list: same entries, same values (4 dp)
mpi = mp.set_index('material_id')
if len(C['rows']) != len(mp) or {r[0] for r in C['rows']} != set(mpi.index): bad.append('mpcomp ids')
for r in C['rows']:
    d = mpi.loc[r[0]]
    for v, x in ((r[3], d.formation_energy_per_atom), (r[4], d.energy_above_hull)):
        if (v is None) != pd.isna(x) or (v is not None and abs(v - x) > 5.1e-5): bad.append(f'{r[0]} energy')
    if r[1] != d.formula_pretty or r[2] != d.cs or r[5] != (d.symmetry or {}).get('symbol') or r[6] != bool(d.get('theoretical')) or r[7] != bool(d.is_stable): bad.append(f'{r[0]} fields')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), systems=len(want), mp_entries=len(mp),
               date=datetime.date.today().isoformat()), open(D / 'alloyspace_verify.json', 'w'), indent=1)
print(f'alloyspace.json: {len(want)} systems ({len(meas)} with measurements); mpcomp.json: {len(mp)} MP entries')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
