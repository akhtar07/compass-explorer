#!/usr/bin/env python3
"""build_expt_data.py -- experimental reference layers, read directly from pinned raw files.

1. Goodall, Data in Brief 26, 104515 (2019), doi:10.1016/j.dib.2019.104515, CC BY 4.0.
   data/raw/goodall_solubility/goodall2019_dib_mmc1.xlsx, sheet 'Data': maximum equilibrium solubility of
   element B (column) in element A (row), at.%, room-temperature solvent phase, maximum over temperature.
   Sheet 'Refs': per-system source when it differs from the default (ASM Handbook Vol. 3, 2016).
2. Kim, Meschel, Nash, Chen, Sci. Data 4, 170162 (2017), doi:10.1038/sdata.2017.162, CC BY 4.0.
   data/raw/kim_dhf/enthalpy_formation.json: measured standard enthalpies of formation (298 K) with
   method, uncertainty and citation, and the MP / OQMD values the authors matched to each entry.

Writes public/data/expt.json. Checked by verify_expt_data.py.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_expt_data.py
"""
import json, hashlib, re, datetime
from pathlib import Path
import openpyxl
from pymatgen.core import Composition, Element

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw'
F_G = RAW / 'goodall_solubility/goodall2019_dib_mmc1.xlsx'
F_K = RAW / 'kim_dhf/enthalpy_formation.json'
SHA = {F_G: 'f7fcb504f92ba911d22f5362cc769404155f58af207dbe02e97ff85ed98b0f03',
       F_K: 'daea68f0188aa2b165778d85770c538c2da0ee09e3992a7e5c6ed788f79d130e'}
for f, h in SHA.items():
    assert hashlib.sha256(f.read_bytes()).hexdigest() == h, f'sha256 changed: {f}'

SYMS = {e.symbol for e in Element}
def key(a, b): return '-'.join(sorted((a, b)))

# ---------------- Goodall solubility matrix ----------------
wb = openpyxl.load_workbook(F_G, data_only=True)
ws = wb['Data']
HDR_ROW, ROW0, COL0 = 5, 6, 3
cols = {}
for c in range(COL0, ws.max_column + 1):
    v = ws.cell(HDR_ROW, c).value
    if v is not None: cols[c] = v.strip()
rows = {}
for r in range(ROW0, ws.max_row + 1):
    v = ws.cell(r, 2).value
    if v is not None: rows[r] = v.strip()
assert set(cols.values()) == set(rows.values()) and len(cols) == 83 and set(cols.values()) <= SYMS
gsol = {}
for r, A in rows.items():
    for c, B in cols.items():
        v = ws.cell(r, c).value
        if v is None: continue
        assert isinstance(v, (int, float)) and 0 <= v <= 100, (A, B, v)
        if A == B: continue
        gsol.setdefault(A, {})[B] = float(v)

# per-system references: a reference cell opens a block; rows below with an empty reference inherit it
DEFAULT = None
refs, ref_of, rejected = [], {}, []
cur = None
for row in wb['Refs'].iter_rows(min_row=4, values_only=True):
    sysl, ref = row[1], row[2]
    if sysl is None: continue
    if sysl.startswith('Unless stated below'):
        DEFAULT = sysl.split('data are taken from the ', 1)[1].strip(); continue
    if ref:
        refs.append(ref.strip()); cur = len(refs) - 1
    for tok in re.split(r'[,.]\s*', sysl):
        m = re.fullmatch(r'\s*([A-Z][a-z]?)-([A-Z][a-z]?)\s*', tok)
        if m and m.group(1) in SYMS and m.group(2) in SYMS:
            ref_of.setdefault(key(m.group(1), m.group(2)), set()).add(cur)
        elif tok.strip().startswith('Additional immiscible'):
            ref_of.setdefault('*' + tok.strip().split()[2] + '-immiscible', set()).add(cur)
        elif tok.strip():
            rejected.append(tok.strip())   # typo in the source sheet (e.g. 'Be-y'); the pair's source is then uncertain
assert DEFAULT and DEFAULT.startswith('ASM Handbook')
gref = {k: sorted(v) for k, v in ref_of.items()}
print('Refs tokens not parseable as an element pair:', rejected)

# ---------------- Kim et al. formation enthalpies ----------------
K = json.load(open(F_K))
hf, hfm = {}, {}
n_bin = 0
for e in K:
    comp = Composition(e['formula'])
    els = sorted(el.symbol for el in comp.elements)
    if len(els) < 2: continue
    n_bin += len(els) == 2
    sh = e.get('standard_enthalpy_formation')
    if not sh: continue
    units = {u: v for v, u in sh}
    H = units['kJ/mol of atom']
    sd = (e.get('uncertainty') or {}).get('standard_deviation')
    sd = {u: v for v, u in sd}['kJ/mol of atom'] if sd else None
    def dft(db, idk, efk):
        d = e.get(db) or {}
        if not d or d.get(efk) is None: return None
        return [d.get(idk), {u: v for v, u in d[efk]}['kJ/mol of atom']]
    rec = dict(
        id=e['id'], f=comp.reduced_formula,
        H=H, sd=sd, T=e.get('ref_temp'), method=e.get('calorimetry_method'), cite=e.get('citation'),
        ps=e.get('pearson_symbol'), sg=e.get('space_group'),
        mp=dft('materials_project', 'mp_id', 'mp_formation_energy'),
        oqmd=dft('oqmd', 'oqmd_id', 'oqmd_formation_energy'))
    if len(els) == 2:
        rec['xB'] = round(comp.get_atomic_fraction(Element(els[1])), 6)
        hf.setdefault(key(*els), []).append(rec)
    else:
        rec['x'] = {el: round(comp.get_atomic_fraction(Element(el)), 6) for el in els}
        hfm.setdefault('-'.join(els), []).append(rec)
for v in hf.values(): v.sort(key=lambda r: r['xB'])

meta = dict(
    built=datetime.date.today().isoformat(),
    goodall=dict(cite='R. Goodall, Data of the maximum solid solubility limits of binary systems of elements, Data in Brief 26, 104515 (2019), doi:10.1016/j.dib.2019.104515',
                 license='CC BY 4.0', file=str(F_G.relative_to(HERE.parent)), sha256=SHA[F_G],
                 definition='maximum equilibrium solubility of B in A, at.%, room-temperature phase of A considered, maximum at any temperature',
                 default_ref=DEFAULT, refs=refs, refs_unparsed=rejected, n_values=sum(len(v) for v in gsol.values()),
                 zero='0 at.% = immiscibility in the solid state (Goodall 2019, Sec. 1)',
                 basis='phase diagrams from experiment or thermodynamic calculation; values read off the diagram where not reported explicitly'),
    kim=dict(cite='G. Kim, S. V. Meschel, P. Nash, W. Chen, Sci. Data 4, 170162 (2017), doi:10.1038/sdata.2017.162',
             license='CC BY 4.0', file=str(F_K.relative_to(HERE.parent)), sha256=SHA[F_K],
             definition='measured standard enthalpy of formation at the reference temperature (298 K), kJ/mol of atoms; MP and OQMD values as matched and recorded by the dataset authors in 2017',
             n_binary=n_bin, n_with_H=sum(len(v) for v in hf.values()), n_systems=len(hf),
             n_multi=sum(len(v) for v in hfm.values()), n_multi_systems=len(hfm),
             n_multi_by_order={str(n): sum(len(v) for k, v in hfm.items() if k.count('-') + 1 == n) for n in (3, 4, 5, 6)}))
out = dict(meta=meta, gsol=gsol, gref=gref, hf=hf, hfm=hfm)
json.dump(out, open(HERE / 'public/data/expt.json', 'w'), separators=(',', ':'))
print(f"Goodall: {meta['goodall']['n_values']} directed values, {len(refs)} references; "
      f"Kim: {meta['kim']['n_with_H']} binary entries with H in {len(hf)} systems (of {n_bin} binary); "
      f"multicomponent {meta['kim']['n_multi']} in {len(hfm)} systems {meta['kim']['n_multi_by_order']}")
