#!/usr/bin/env python3
"""build_notes.py -- per-system caveats shown on the system pages, generated from the referee-2 audit outputs:
referee2/r2_cupd.json (Cu-Pd ordering in the evaluated description), referee2/r2_ord_audit.json (systems whose
intermetallic label rests only on ordered states of fcc/bcc/hcp-based order-disorder descriptions),
referee2/r2_goodall.json (isomorphous label vs complete solubility in the Goodall 2019 compilation).
Writes public/data/notes.json."""
import json, datetime
from pathlib import Path
HERE = Path(__file__).resolve().parent; RD = HERE.parent / 'referee2'
cu = json.load(open(RD / 'r2_cupd.json')); oa = json.load(open(RD / 'r2_ord_audit.json')); go = json.load(open(RD / 'r2_goodall.json'))
N = {}
def add(p, kind, text): N.setdefault(p, []).append(dict(kind=kind, text=text))
_cp = oa['od_ord']['systems']['Cu-Pd']['models']
assert all(m['n_compared'] > 0 and isinstance(m['max_abs_dG_equal_sites'], float) and m['max_abs_dG_equal_sites'] < 1e-6
           for m in _cp.values() if m['disordered_phase']), 'Cu-Pd partitioned models not shown consistent'
add('Cu-Pd', 'artefact', f"In the grid the ordered L1₂ state is the minimum of this description as pycalphad evaluates it "
    f"({cu['T900']['ordering_gain']:.2f} kJ/mol below disordered fcc at 900 K, x(Pd) = 0.5) and it stays below the liquid at 1546 K "
    f"({cu['T1546']['ordering_gain']:.2f} kJ/mol). The partitioned order–disorder model is read consistently (ordered and disordered parts agree at "
    f"equal site fractions), so this is what the description gives as evaluated here; it has not been reproduced with the assessors' software. "
    f"The Goodall (2019) compilation lists complete mutual solubility. The solubility curves and the isomorphous label (present in the visual reading v1.0, "
    f"absent here) are affected.")
for p, v in oa['od_ord']['systems'].items():
    if v['inter_only_od'] and 'y_intermetallic' in v['v2']:
        add(p, 'check', f"The intermetallic label rests only on ordered states of an order–disorder description "
            f"({', '.join(q.replace('#ORD', ' (ordered)') for q in v['od_ord'])}). Many such orderings are real; this one has not been checked against the published diagram.")
WHY = dict(gap='a same-structure miscibility gap', diff='a two-phase field between different structures', ord='an ordered phase', nosolid='no fully solid isotherm at or above 298 K')
for t in go['iso']['table']:
    a, b = t['pair'].split('-')
    if t['kind'] == 'g100_not_iso':
        add(t['pair'], 'compilation', f"The Goodall (2019) literature compilation lists complete mutual solubility (100 at.% both ways), but the label is not isomorphous: "
            f"in the computed grid every fully solid isotherm at or above 298 K shows {' and '.join(WHY[w] for w in t['why'])}."
            + (" The visual reading v1.0 had it isomorphous." if t['v1_iso'] else ''))
    else:
        add(t['pair'], 'compilation', f"Labelled isomorphous, while the Goodall (2019) compilation gives {t['gAB']:g} at.% {b} in {a} and {t['gBA']:g} at.% {a} in {b}: "
            f"the compilation refers to the room-temperature phase of the solvent, and the continuous solid solution of the assessment is a high-temperature phase.")
json.dump(dict(meta=dict(built=datetime.date.today().isoformat(), sources=['referee2/r2_cupd.json', 'referee2/r2_ord_audit.json', 'referee2/r2_goodall.json']), notes=N),
          open(HERE / 'public/data/notes.json', 'w'), indent=1, ensure_ascii=False)
print(len(N), 'systems with notes:', sorted(N))
