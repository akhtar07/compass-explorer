#!/usr/bin/env python3
"""build_multi_data.py -- inputs for the multicomponent (3, 4, 5, ... element) alloy designer.

Empirical solid-solution parameters, each with its literature source:
  dS_mix = -R sum c ln c                               (ideal configurational entropy)
  dH_mix = sum_{i<j} 4 dH_ij c_i c_j                  (Takeuchi & Inoue, Mater. Trans. 46, 2817 (2005); dH_ij =
                                                         Miedema liquid mixing enthalpy at equiatomic composition)
  delta  = 100 sqrt(sum c (1 - r/rbar)^2)              (r = Miracle et al. 2010 radii, as in matminer YangSolidSolution)
  Omega  = Tm dS_mix / |dH_mix|,  Tm = sum c Tm_i      (Yang & Zhang, Mater. Chem. Phys. 132, 233 (2012))
  VEC    = sum c VEC_i, VEC_i = s + p + d valence electrons (filled 4f/5f not counted), the convention of
           Guo et al., J. Appl. Phys. 109, 103505 (2011): Hf 4, Ta 5, W 6, Cu 11. Checked against the VEC column
           of Machaka et al., Data in Brief 38, 107346 (2021) by verify_multi_data.py.
  dX     = sqrt(sum c (X_i - Xbar)^2)                   (Pauling X, pymatgen, as on the solubility panel)
The browser computes these from the per-element / per-pair inputs written here; the builder also writes
Python-computed values for reference compositions, which the verifier and the UI smoke test compare against.

Raw inputs (data/raw/matminer_tables, copied from matminer 0.9.3, byte-identical to the GitHub source, BSD-style
licence in matminer_LICENSE.txt): MiedemaLiquidDeltaHf.tsv, MiracleRadius.table, MeltingT.table, NsValence.table, NpValence.table, NdValence.table.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_multi_data.py
"""
import json, hashlib, math, datetime
from pathlib import Path
from pymatgen.core import Element

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw/matminer_tables'
SHA = {'MiedemaLiquidDeltaHf.tsv': '5b461ab99d7605fb8b306bda9cfe047b266ffa3e67387cb4b0ffeccaf57a5f48',
       'MiracleRadius.table': 'cd5bf8fb5dee765f3582b0960cd0b96a8efcf417a4e501e44afb8e3fdad048f7',
       'MeltingT.table': 'd5d52d5292dd9788bd326543a1f33219b34c141b863d5594ca212ca63205f02f',
       'NsValence.table': '71b75922317cb942599b198fb26155dfb5cadcfe45d08a28361997dec03a663e',
       'NpValence.table': 'f4984b992230957bdd90ee7e1d83232966928840aec0a3e0d917148ceadc5817',
       'NdValence.table': 'b9a3f4ee220653c1d955aec3e1158a10dc2cd69258a2de5571e4aebd670234f0'}
for f, h in SHA.items():
    assert hashlib.sha256((RAW / f).read_bytes()).hexdigest() == h, f
R_GAS = 8.314  # J/(mol K), as in matminer YangSolidSolution

def table(name):  # Magpie tables: one value per line, line i = atomic number i
    out = {}
    for z, line in enumerate((RAW / name).read_text().splitlines(), start=1):
        v = line.strip()
        if v and v not in ('NA', 'Missing') and z <= 118: out[Element.from_Z(z).symbol] = float(v)
    return out
rM, Tm = table('MiracleRadius.table'), table('MeltingT.table')
_s, _p, _d = table('NsValence.table'), table('NpValence.table'), table('NdValence.table')
VEC = {e: _s[e] + _p[e] + _d[e] for e in _s if e in _p and e in _d}

dH = {}
for line in (RAW / 'MiedemaLiquidDeltaHf.tsv').read_text().splitlines()[1:]:
    a, b, v = line.split()
    k = '-'.join(sorted((a, b)))
    assert k not in dH or dH[k] == float(v), k
    dH[k] = float(v)

site_els = json.load(open(HERE / 'public/data/elements.json'))
syms = sorted(s for s, e in site_els.items() if e.get('has_data'))
el = {}
for s in syms:
    X = Element(s).X
    el[s] = dict(r=rM.get(s), Tm=Tm.get(s), VEC=VEC.get(s), X=None if math.isnan(X) else X)
dH = {k: v for k, v in dH.items() if all(x in el for x in k.split('-'))}

def params(comp):
    tot = sum(comp.values()); c = {k: v / tot for k, v in comp.items()}
    E = sorted(c)
    out = dict(dS=-R_GAS * sum(x * math.log(x) for x in c.values() if x > 0))
    pairs = [(a, b) for i, a in enumerate(E) for b in E[i + 1:]]
    miss = [f'{a}-{b}' for a, b in pairs if f'{a}-{b}' not in dH]
    out['dH'] = None if miss else sum(4 * dH[f'{a}-{b}'] * c[a] * c[b] for a, b in pairs)
    if all(el[e]['r'] for e in E):
        rb = sum(c[e] * el[e]['r'] for e in E)
        out['delta'] = 100 * math.sqrt(sum(c[e] * (1 - el[e]['r'] / rb) ** 2 for e in E))
    else: out['delta'] = None
    out['Tm'] = sum(c[e] * el[e]['Tm'] for e in E) if all(el[e]['Tm'] for e in E) else None
    out['Omega'] = None if out['dH'] is None or out['Tm'] is None or out['dH'] == 0 else out['Tm'] * out['dS'] / abs(out['dH'] * 1000)
    out['VEC'] = sum(c[e] * el[e]['VEC'] for e in E) if all(el[e]['VEC'] is not None for e in E) else None
    if all(el[e]['X'] is not None for e in E):
        xb = sum(c[e] * el[e]['X'] for e in E); out['dX'] = math.sqrt(sum(c[e] * (el[e]['X'] - xb) ** 2 for e in E))
    else: out['dX'] = None
    out['missing_pairs'] = miss
    return out

REF = {'CoCrFeMnNi': dict(Co=1, Cr=1, Fe=1, Mn=1, Ni=1), 'AlCoCrFeNi': dict(Al=1, Co=1, Cr=1, Fe=1, Ni=1),
       'Al0.5CoCrCuFeNi': dict(Al=0.5, Co=1, Cr=1, Cu=1, Fe=1, Ni=1), 'NbMoTaW': dict(Nb=1, Mo=1, Ta=1, W=1),
       'HfNbTaTiZr': dict(Hf=1, Nb=1, Ta=1, Ti=1, Zr=1), 'CoCrNi': dict(Co=1, Cr=1, Ni=1),
       'Ti50Ni50': dict(Ti=1, Ni=1), 'Cu46Zr46Al8': dict(Cu=46, Zr=46, Al=8)}
check = {k: dict(comp=v, **params(v)) for k, v in REF.items()}

# observed hit rates of the two rules on an independent experimental compilation (Machaka et al. 2021, CC BY 4.0,
# data/raw/machaka_hea, pinned); alloys with an element outside the tables are skipped and counted
import pandas as pd
MK = HERE.parent / 'data/raw/machaka_hea/HEA_Phase_DataSet_v1d.csv'
assert hashlib.sha256(MK.read_bytes()).hexdigest() == 'e4bafd645cd3b1b58953e350d479f1ad60c63588a883d0ae9d8651d2c96eeb12'
mk = pd.read_csv(MK, encoding='latin-1'); mcols = list(mk.columns[2:27])
yz_tab = dict(tp=0, fp=0, fn=0, tn=0); guo_tab = {}; skipped = 0; used = 0
yz_u = dict(tp=0, fp=0, fn=0, tn=0); guo_u = {}; seen = set()   # distinct (composition, observed phase) pairs counted once
for r in mk.to_dict('records'):
    comp = {e: float(r[e]) for e in mcols if r[e] == r[e] and float(r[e]) > 0}
    ph = r['Phases']
    if not comp or ph != ph: continue
    if any(e not in el for e in comp): skipped += 1; continue
    q = params(comp)
    if q['Omega'] is None or q['delta'] is None or q['VEC'] is None: skipped += 1; continue
    used += 1
    ss = ph in ('BCC_SS', 'FCC_SS', 'FCC_PLUS_BCC'); pred = q['Omega'] >= 1.1 and q['delta'] <= 6.6
    yz_tab['tp' if pred and ss else 'fp' if pred else 'fn' if ss else 'tn'] += 1
    if ss:
        g = 'FCC_SS' if q['VEC'] >= 8.0 else 'BCC_SS' if q['VEC'] < 6.87 else 'FCC_PLUS_BCC'
        guo_tab.setdefault(ph, {}).setdefault(g, 0); guo_tab[ph][g] += 1
    tot = sum(comp.values()); key = (tuple(sorted((e, round(v / tot, 4)) for e, v in comp.items())), ph)
    if key in seen: continue
    seen.add(key); yz_u['tp' if pred and ss else 'fp' if pred else 'fn' if ss else 'tn'] += 1
    if ss: guo_u.setdefault(ph, {}).setdefault(g, 0); guo_u[ph][g] += 1
n_ss = sum(sum(v.values()) for v in guo_tab.values())
hits = dict(source='Machaka et al., Data in Brief 38, 107346 (2021), CC BY 4.0; rows as published (repeated alloys counted per row)',
            n_rows_used=used, n_rows_skipped=skipped, yz=yz_tab,
            yz_precision=yz_tab['tp'] / max(1, yz_tab['tp'] + yz_tab['fp']), yz_recall=yz_tab['tp'] / max(1, yz_tab['tp'] + yz_tab['fn']),
            guo=guo_tab, guo_n=n_ss, guo_accuracy=sum(guo_tab.get(k, {}).get(k, 0) for k in guo_tab) / max(1, n_ss))
n_su = sum(sum(v.values()) for v in guo_u.values())
hits['distinct'] = dict(n=len(seen), yz=yz_u, yz_precision=yz_u['tp'] / max(1, yz_u['tp'] + yz_u['fp']), yz_recall=yz_u['tp'] / max(1, yz_u['tp'] + yz_u['fn']),
                        guo=guo_u, guo_n=n_su, guo_accuracy=sum(guo_u.get(k, {}).get(k, 0) for k in guo_u) / max(1, n_su))
print('rule hit rates:', {k: v for k, v in hits.items() if k != 'source'})

meta = dict(built=datetime.date.today().isoformat(), R=R_GAS, hits=hits,
            sources=dict(
                dH='Miedema-model liquid mixing enthalpy at equiatomic composition, tabulated by Takeuchi & Inoue, Mater. Trans. 46, 2817 (2005), doi:10.2320/matertrans.46.2817; file MiedemaLiquidDeltaHf.tsv from matminer (model estimate, not a measurement)',
                r='Miracle et al., Int. Mater. Rev. 55, 218 (2010), doi:10.1179/095066010X12646898728200 (MAGPIE MiracleRadius table, pm)',
                Tm='MAGPIE MeltingT table (K), source listed as Mathematica ElementData',
                VEC='s + p + d valence electrons from the MAGPIE NsValence, NpValence and NdValence tables (filled 4f / 5f not counted; filled 3d-5d counted, e.g. Cu 11, Zn 12, Ga 13), the convention of Guo et al. 2011',
                X='Pauling electronegativity, pymatgen'),
            files={k: dict(file=f'data/raw/matminer_tables/{k}', sha256=v) for k, v in SHA.items()},
            licence='matminer data files: matminer licence (BSD-style, data/raw/matminer_tables/matminer_LICENSE.txt); values attributed to the sources above',
            rules=[
                dict(id='yz', name='Yang & Zhang (2012)', cite='X. Yang, Y. Zhang, Mater. Chem. Phys. 132, 233 (2012), doi:10.1016/j.matchemphys.2011.11.021',
                     text='solid solution favoured when Ω ≥ 1.1 and δ ≤ 6.6 %', Omega_min=1.1, delta_max=6.6),
                dict(id='guo', name='Guo et al. (2011)', cite='S. Guo, C. Ng, J. Lu, C. T. Liu, J. Appl. Phys. 109, 103505 (2011), doi:10.1063/1.3587228',
                     text='among solid-solution alloys: VEC ≥ 8 FCC, VEC < 6.87 BCC, in between FCC + BCC', fcc_min=8.0, bcc_max=6.87),],
            note='Empirical screening rules calibrated on cast multi-principal-element alloys; they are not CALPHAD calculations and not predictions of the paper\'s classifier, which is binary-only.')
json.dump(dict(meta=meta, el=el, dH=dH, check=check), open(HERE / 'public/data/multi.json', 'w'), separators=(',', ':'))
print(f'{len(el)} elements, {len(dH)} pair enthalpies; missing r: {[s for s in el if not el[s]["r"]]}; '
      f'missing VEC: {[s for s in el if el[s]["VEC"] is None]}; missing Tm: {[s for s in el if not el[s]["Tm"]]}')
# known outcomes (cast alloys, widely reported): refractory NbMoTaW and HfNbTaTiZr are single BCC, CoCrFeMnNi single FCC
assert check['NbMoTaW']['VEC'] < 6.87 and check['HfNbTaTiZr']['VEC'] < 6.87 and check['CoCrFeMnNi']['VEC'] >= 8.0, 'VEC convention'
for k, v in check.items(): print(k, {a: (round(b, 3) if isinstance(b, float) else b) for a, b in v.items() if a != 'comp'})
