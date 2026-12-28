#!/usr/bin/env python3
"""build_solubility.py -- terminal solid solubility and classical-rule fields for the explorer.

Writes public/data/solubility.json:
  sys[pair] = {T: [K], sA: [x_B in the A-terminal phase], sB: [x_A in the B-terminal phase],
               maxA: [s, T] (largest solubility of B in A over the solid range), maxB: [s, T],
               TmA, TmB (onset of melting at the pure ends, K), inter: [intermediate phase names],
               iso: bool (continuous solid solution at some temperature),
               dH_mie (Miedema equiatomic formation enthalpy, kJ/mol, the paper's implementation),
               dphi_mie, dnws13_mie (Miedema |delta phi*|, |delta n_ws^1/3|),
               dr_A, dr_B (size mismatch |r_A - r_B| / r_solvent, %, metallic radii), dX (|X_A - X_B|, Pauling)}
  el[sym] = {r: metallic radius (A), X: Pauling electronegativity}   (pymatgen, cited in meta)
Solubility curves come from referee3/labels_v21_auto.json, i.e. extract_labels.analyse() on the
pycalphad vertex grids the v2.1 labels were read from (referee3/grids_v21, referee3/r3_labels.py) (s is the tie-line end composition, not a cell edge).
Null where the terminal phase is not a single solid phase at that temperature.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_solubility.py   (from compass-app/)
"""
import json, sys, math, warnings
from pathlib import Path
import numpy as np
warnings.filterwarnings('ignore')
import importlib.metadata as md
from pymatgen.core import Element

HERE = Path(__file__).resolve().parent; NC = HERE.parent
sys.path.insert(0, str(NC / 'referee2'))
import os; os.chdir(NC)
import r2_common as R

DATA = HERE / 'public/data'
PAIRS = json.load(open(DATA / 'pairs.json'))
AUTO = json.load(open(NC / 'referee3/labels_v21_auto.json'))

def r4(v):
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else round(float(v), 5)

D = R.Data(labels='data/processed/labels/phase_labels_970_v2.1.csv', compass='referee2/descriptors/features_compass_v9c.csv')
MIE = {p: D.XMIE[i] for i, p in enumerate(D.df['pair'])}

els = sorted({x for p in PAIRS for x in (p['A'], p['B'])})
EL = {}
for e in els:
    E = Element(e)
    r = E.metallic_radius; X = E.X
    EL[e] = {'r': None if r is None or (isinstance(r, float) and math.isnan(r)) else float(r),
             'X': None if X is None or (isinstance(X, float) and math.isnan(X)) else float(X)}

out, miss = {}, []
for p in PAIRS:
    k = p['pair']; a = AUTO.get(k)
    if a is None or 'error' in a: miss.append(k); continue
    T = np.array(a['T']); sA = np.array(a['sA'], float); sB = np.array(a['sB'], float)
    def mx(s):
        if not np.isfinite(s).any(): return None
        i = int(np.nanargmax(s)); return [r4(s[i]), round(float(T[i]), 1)]
    m = MIE.get(k); A, B = p['A'], p['B']
    rA, rB, XA, XB = EL[A]['r'], EL[B]['r'], EL[A]['X'], EL[B]['X']
    out[k] = dict(T=[round(float(t), 1) for t in T], sA=[r4(v) for v in sA], sB=[r4(v) for v in sB],
                  maxA=mx(sA), maxB=mx(sB), TmA=round(a['TmA'], 1), TmB=round(a['TmB'], 1),
                  inter=a['inter'], iso=len(a['iso_T']) > 0,
                  dH_mie=None if m is None or not np.isfinite(m[2]) else round(float(m[2]), 2),
                  dphi_mie=None if m is None or not np.isfinite(m[0]) else round(float(m[0]), 3),
                  dnws13_mie=None if m is None or not np.isfinite(m[1]) else round(float(m[1]), 3),
                  dr_A=None if not (rA and rB) else round(abs(rA - rB) / rA * 100, 2),
                  dr_B=None if not (rA and rB) else round(abs(rA - rB) / rB * 100, 2),
                  dX=None if XA is None or XB is None else round(abs(XA - XB), 2))
meta = dict(source_solubility='pycalphad vertex grids (referee3/grids_v21) analysed by referee2/extract_labels.py (referee3/labels_v21_auto.json)',
            source_miedema='referee2/r2_common.py Data._miedema (paper implementation; parameters referee2/Miedema.csv)',
            source_elements=f'pymatgen {md.version("pymatgen")}: metallic radius, Pauling electronegativity',
            n=len(out), missing=miss,
            definitions={'sA': 'mole fraction of B dissolved in the A-terminal solid phase (tie-line end)',
                         'maxA': '[largest sA, temperature K]', 'TmA': 'onset of melting at the A end (K)',
                         'dr_A': '|r_A - r_B| / r_A x 100 (Hume-Rothery 15 % rule uses the solvent radius)'})
json.dump(dict(meta=meta, el=EL, sys=out), open(DATA / 'solubility.json', 'w'), separators=(',', ':'))
print('solubility.json:', len(out), 'systems; missing', miss, '; Miedema for', sum(v['dH_mie'] is not None for v in out.values()))
