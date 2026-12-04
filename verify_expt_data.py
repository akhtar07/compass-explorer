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
    if len(c) != 2 or not e.get('standard_enthalpy_formation'): continue
    a, b = sorted(c)
    H = [v for v, u in e['standard_enthalpy_formation'] if u == 'kJ/mol of atom'][0]
    want[e['id']] = (f'{a}-{b}', round(c[b] / (c[a] + c[b]), 6), H)
have = {r['id']: (k, r['xB'], r['H'], r) for k, v in E['hf'].items() for r in v}
if set(want) != set(have): bad.append(f'kim ids {len(want)} vs {len(have)}')
byid = {e['id']: e for e in K}
for i, (k, x, H) in want.items():
    if i not in have: continue
    hk, hx, hH, r = have[i]
    if hk != k or abs(hx - x) > 1e-6 or hH != H: bad.append(f'kim {i}')
    e = byid[i]
    for db, idk, efk in (('materials_project', 'mp_id', 'mp_formation_energy'), ('oqmd', 'oqmd_id', 'oqmd_formation_energy')):
        d = e.get(db) or {}
        w = None if not d or d.get(efk) is None else [d[idk], [v for v, u in d[efk] if u == 'kJ/mol of atom'][0]]
        if r['mp' if db == 'materials_project' else 'oqmd'] != w: bad.append(f'kim {i} {db}')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=len(got) + len(have),
               date=datetime.date.today().isoformat()), open(HERE / 'public/data/expt_verify.json', 'w'), indent=1)
print(f'expt.json: {len(got)} solubility values, {len(have)} formation enthalpies re-read')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
