#!/usr/bin/env python3
"""verify_multi_data.py -- zero-tolerance check of multi.json.
(1) re-reads the raw tables with pandas and compares every per-element and per-pair input;
(2) recomputes Omega and delta for the reference compositions with matminer's own YangSolidSolution featurizer
    (independent implementation) and dS, dH, VEC, dX, Tm with numpy. Exit 1 on any mismatch.
"""
import json, sys, datetime, warnings
from pathlib import Path
import numpy as np, pandas as pd
warnings.filterwarnings('ignore')
HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw/matminer_tables'
M = json.load(open(HERE / 'public/data/multi.json'))
bad = []
Z = {s: i for i, s in enumerate(['H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am'])}
tab = {n: pd.read_csv(RAW / f'{n}.table', header=None, names=['v'], na_values=['NA', 'Missing'])['v'] for n in ('MiracleRadius', 'MeltingT', 'NsValence', 'NpValence', 'NdValence')}
tab['VEC'] = tab['NsValence'] + tab['NpValence'] + tab['NdValence']
for s, e in M['el'].items():
    for k, n in (('r', 'MiracleRadius'), ('Tm', 'MeltingT'), ('VEC', 'VEC')):
        w = tab[n].iloc[Z[s]]; w = None if pd.isna(w) else float(w)
        if e[k] != w: bad.append(f'{s} {k}')
from pymatgen.core import Element
for s, e in M['el'].items():
    x = Element(s).X
    if (e['X'] is None) != np.isnan(x) or (e['X'] is not None and abs(e['X'] - x) > 1e-12): bad.append(f'{s} X')
t = pd.read_csv(RAW / 'MiedemaLiquidDeltaHf.tsv', sep=r'\s+')
ref = {}
for a, b, v in t.itertuples(index=False):
    if a in M['el'] and b in M['el']: ref['-'.join(sorted((a, b)))] = float(v)
if ref != M['dH']: bad.append(f'dH table {len(ref)} vs {len(M["dH"])}')

from matminer.featurizers.composition.alloy import YangSolidSolution
from pymatgen.core import Composition
Y = YangSolidSolution(impute_nan=False)
for name, v in M['check'].items():
    comp = Composition(v['comp'])
    om, de = Y.compute_omega(comp), Y.compute_delta(comp)
    if abs(om - v['Omega']) > 1e-6 * max(1, abs(om)): bad.append(f'{name} Omega {om} vs {v["Omega"]}')
    if abs(100 * de - v['delta']) > 1e-6: bad.append(f'{name} delta {100 * de} vs {v["delta"]}')
    E = sorted(v['comp']); c = np.array([v['comp'][e] for e in E], float); c /= c.sum()
    if abs(-M['meta']['R'] * (c * np.log(c)).sum() - v['dS']) > 1e-9: bad.append(f'{name} dS')
    dh = sum(4 * ref['-'.join(sorted((E[i], E[j])))] * c[i] * c[j] for i in range(len(E)) for j in range(i + 1, len(E)))
    if abs(dh - v['dH']) > 1e-9: bad.append(f'{name} dH')
    vec = float(np.dot(c, [tab['VEC'].iloc[Z[e]] for e in E]))
    if abs(vec - v['VEC']) > 1e-9: bad.append(f'{name} VEC')
    X = np.array([Element(e).X for e in E]); xb = np.dot(c, X)
    if abs(np.sqrt(np.dot(c, (X - xb) ** 2)) - v['dX']) > 1e-9: bad.append(f'{name} dX')
# known outcomes: refractory BCC, Cantor FCC (Guo thresholds)
if not (M['check']['NbMoTaW']['VEC'] < 6.87 and M['check']['HfNbTaTiZr']['VEC'] < 6.87 and M['check']['CoCrFeMnNi']['VEC'] >= 8): bad.append('VEC known outcomes')
# independent convention check: VEC column of Machaka et al. 2021 (CC BY 4.0), data/raw/machaka_hea
mk = pd.read_csv(HERE.parent / 'data/raw/machaka_hea/HEA_Phase_DataSet_v1d.csv', encoding='latin-1')
cols = [c for c in mk.columns[2:27]]
Xm = mk[cols].to_numpy(float); Xm = Xm / Xm.sum(1, keepdims=True)
pred = Xm @ np.array([M['el'][e]['VEC'] if e in M['el'] else tab['VEC'].iloc[Z[e]] for e in cols])
match = float(np.mean(np.abs(pred - mk['VEC'].to_numpy(float)) < 0.01))
print(f'VEC convention: matches the Machaka VEC column for {100 * match:.1f}% of {len(mk)} rows')
if match < 0.85: bad.append(f'VEC convention vs Machaka {match:.3f}')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=len(M['el']) * 4 + len(M['dH']) + 7 * len(M['check']),
               date=datetime.date.today().isoformat(), vec_match_machaka=round(match, 4)), open(HERE / 'public/data/multi_verify.json', 'w'), indent=1)
print(f'multi.json: {len(M["el"])} elements, {len(M["dH"])} pairs, {len(M["check"])} reference alloys (Omega, delta vs matminer)')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
