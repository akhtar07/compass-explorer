#!/usr/bin/env python3
"""verify_expt_data.py -- zero-tolerance check of expt.json against the raw files, by a separate code path
(pandas for the xlsx, a regex formula parser instead of pymatgen for the JSON). Exit 1 on any mismatch.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_expt_data.py
"""
import json, re, sys, hashlib, datetime
from pathlib import Path
import pandas as pd

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw'
E = json.load(open(HERE / 'public/data/expt.json'))
bad = []
for k in ('goodall', 'kim'):
    f = HERE.parent / E['meta'][k]['file']
    if hashlib.sha256(f.read_bytes()).hexdigest() != E['meta'][k]['sha256']: bad.append(f'sha {k}')

# Goodall: header row has the column symbols, column B the row symbols
df = pd.read_excel(RAW / 'goodall_solubility/goodall2019_dib_mmc1.xlsx', sheet_name='Data', header=None)
hr = df.index[df.iloc[:, 1].astype(str).str.strip() == 'Element A'][0] + 1
colsym = {j: str(df.iat[hr, j]).strip() for j in range(2, df.shape[1]) if pd.notna(df.iat[hr, j])}
ref = {}
for i in range(hr + 1, df.shape[0]):
    a = df.iat[i, 1]
    if pd.isna(a): continue
    for j, b in colsym.items():
        v = df.iat[i, j]
        if pd.notna(v) and str(a).strip() != b: ref[(str(a).strip(), b)] = float(v)
got = {(a, b): v for a, d in E['gsol'].items() for b, v in d.items()}
if set(ref) != set(got): bad.append(f'goodall keys {len(ref)} vs {len(got)}')
bad += [f'goodall {k}' for k in ref if k in got and ref[k] != got[k]]

# Goodall Refs sheet, re-parsed: block = a reference cell plus the following rows with an empty reference cell
rf = pd.read_excel(RAW / 'goodall_solubility/goodall2019_dib_mmc1.xlsx', sheet_name='Refs', header=None)
syms = set(E['gsol']) | {b for d in E['gsol'].values() for b in d}
blocks, pairs, unp, cur = [], {}, [], -1
for i in range(rf.shape[0]):
    sy, rr = rf.iat[i, 1], rf.iat[i, 2] if rf.shape[1] > 2 else None
    if pd.isna(sy) or str(sy).strip() in ('Systems',) or str(sy).startswith('Unless'): continue
    if pd.notna(rr): blocks.append(str(rr).strip()); cur += 1
    for t in str(sy).replace('.', ',').split(','):
        t = t.strip()
        if not t: continue
        ab = t.split('-')
        if len(ab) == 2 and ab[0] in syms and ab[1] in syms: pairs.setdefault('-'.join(sorted(ab)), set()).add(cur)
        elif t.startswith('Additional immiscible'): pairs.setdefault('*' + t.split()[2] + '-immiscible', set()).add(cur)
        else: unp.append(t)
if blocks != E['meta']['goodall']['refs']: bad.append('goodall refs list')
if {k: sorted(v) for k, v in pairs.items()} != E['gref']: bad.append('goodall per-system refs')
if unp != E['meta']['goodall']['refs_unparsed']: bad.append(f'goodall unparsed {unp}')

# Kim: own formula parser
def parse(f):
    out = {}
    for el, n in re.findall(r'([A-Z][a-z]?)([0-9.]*)', f):
        out[el] = out.get(el, 0) + (float(n) if n else 1.0)
    return out
K = json.load(open(RAW / 'kim_dhf/enthalpy_formation.json'))
want = {}
for e in K:
    c = parse(e['formula'])
    if len(c) < 2 or not e.get('standard_enthalpy_formation'): continue
    els = sorted(c); tot = sum(c.values())
    H = [v for v, u in e['standard_enthalpy_formation'] if u == 'kJ/mol of atom'][0]
    want[e['id']] = ('-'.join(els), {el: round(c[el] / tot, 6) for el in els}, H)
have = {r['id']: (k, {k.split('-')[0]: round(1 - r['xB'], 6), k.split('-')[1]: r['xB']} if 'xB' in r else r['x'], r['H'], r)
        for src in ('hf', 'hfm') for k, v in E[src].items() for r in v}
if set(want) != set(have): bad.append(f'kim ids {len(want)} vs {len(have)}')
byid = {e['id']: e for e in K}
for i, (k, x, H) in want.items():
    if i not in have: continue
    hk, hx, hH, r = have[i]
    if hk != k or any(abs(hx[el] - x[el]) > 2e-6 for el in x) or hH != H: bad.append(f'kim {i}')
    e = byid[i]
    sd = (e.get('uncertainty') or {}).get('standard_deviation')
    sd = [v for v, u in sd if u == 'kJ/mol of atom'][0] if sd else None
    for fld, w in (('sd', sd), ('T', e.get('ref_temp')), ('method', e.get('calorimetry_method')), ('cite', e.get('citation')),
                   ('ps', e.get('pearson_symbol')), ('sg', e.get('space_group'))):
        if r[fld] != w: bad.append(f'kim {i} {fld}')
    for db, idk, efk in (('materials_project', 'mp_id', 'mp_formation_energy'), ('oqmd', 'oqmd_id', 'oqmd_formation_energy')):
        d = e.get(db) or {}
        w = None if not d or d.get(efk) is None else [d[idk], [v for v, u in d[efk] if u == 'kJ/mol of atom'][0]]
        if r['mp' if db == 'materials_project' else 'oqmd'] != w: bad.append(f'kim {i} {db}')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=len(got) + len(have),
               date=datetime.date.today().isoformat()), open(HERE / 'public/data/expt_verify.json', 'w'), indent=1)
print(f'expt.json: {len(got)} solubility values, {len(have)} formation enthalpies re-read')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
