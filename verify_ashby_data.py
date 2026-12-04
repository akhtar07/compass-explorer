#!/usr/bin/env python3
"""verify_ashby_data.py -- zero-tolerance check of every value the Ashby chart ships.

Independent of build_ashby_data.py (no shared code): compounds are re-derived from the raw harvests by id and
compared field by field, and cross-checked against the separately processed data/processed/binaries/binaries_all.csv;
element values are re-read through pymatgen's Element API (unit-aware conversion, not the json file) and the price
snapshot; dft_by_system elastic references and pairs.json props are checked for consistency with both.
Exits 1 on any mismatch.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_ashby_data.py
"""
import json, csv, sys, math, warnings
from pathlib import Path
warnings.filterwarnings('ignore')
import pandas as pd
from pymatgen.core import Element

HERE = Path(__file__).resolve().parent; NC = HERE.parent; RAW = NC / 'data/raw'; D = HERE / 'public/data'
bad = []
def chk(ok, msg):
    if not ok: bad.append(msg)
def close(a, b, tol):
    if a is None or b is None: return a is None and b is None
    return abs(a - b) <= tol

C = json.load(open(D / 'ashby_compounds.json')); cols = C['cols']
R = [dict(zip(cols, r)) for r in C['rows']]
mp = {d['material_id']: d for d in json.load(open(RAW / 'mp/summary_metal_binaries.json'))}
mpe = {d['material_id']: d for d in json.load(open(RAW / 'mp/elasticity_metal_binaries.json'))}
jv = {d['jid']: d for d in json.load(open(RAW / 'jarvis/jarvis_metal_binaries.json'))}
bn = pd.read_csv(NC / 'data/processed/binaries/binaries_all.csv', low_memory=False, dtype={'source_id': str}).set_index('source_id')
pairs = json.load(open(D / 'pairs.json')); PS = {p['pair'] for p in pairs}
f = lambda x: float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) else None

ids = [r['id'] for r in R]; chk(len(ids) == len(set(ids)), 'duplicate compound ids')
for r in R:
    i = r['id']; chk(r['pair'] in PS, f'{i} pair {r["pair"]} not a site system')
    A, B = r['pair'].split('-')
    if r['src'] == 'MP':
        d = mp.get(i); chk(d is not None, f'{i} not in MP raw')
        if d is None: continue
        chk(set(d['elements']) == {A, B}, f'{i} elements')
        chk(r['formula'] == d['formula_pretty'], f'{i} formula')
        chk(close(r['Ef'], f(d['formation_energy_per_atom']), 6e-5), f'{i} Ef')
        chk(close(r['hull'], f(d['energy_above_hull']), 6e-5), f'{i} hull')
        chk(r['stable'] == bool(d['is_stable']), f'{i} stable')
        chk(close(r['rho'], f(d['density']), 6e-5), f'{i} rho')
        e = mpe.get(i)
        if r['K'] is not None:
            chk(e is not None, f'{i} elastic without raw doc')
            K, G = e['bulk_modulus']['vrh'], e['shear_modulus']['vrh']
            chk(close(r['K'], K, 0.006) and close(r['G'], G, 0.006), f'{i} K/G')
            chk(e['bulk_modulus']['voigt'] >= e['bulk_modulus']['reuss'] > 0 and e['shear_modulus']['voigt'] >= e['shear_modulus']['reuss'] > 0, f'{i} Hill bounds')
            chk(e['bulk_modulus']['voigt'] / e['bulk_modulus']['reuss'] <= 2 and e['shear_modulus']['voigt'] / e['shear_modulus']['reuss'] <= 2, f'{i} bound ratio')
            chk(close(r['nu'], e['homogeneous_poisson'], 0.01), f'{i} nu vs MP homogeneous_poisson')
        elif e is not None:   # rejected: must fail at least one admissibility rule
            b, s = e.get('bulk_modulus') or {}, e.get('shear_modulus') or {}
            v = [f(b.get(k)) for k in ('voigt', 'reuss', 'vrh')] + [f(s.get(k)) for k in ('voigt', 'reuss', 'vrh')]
            ok = (None not in v and v[1] > 0 and v[4] > 0 and v[0] >= v[1] and v[3] >= v[4] and 0 < v[2] < 1000 and 0 < v[5] < 1000
                  and v[0] / v[1] <= C['meta']['rules']['VR_MAX'] and v[3] / v[4] <= C['meta']['rules']['VR_MAX'])
            chk(not ok, f'{i} admissible MP tensor was dropped')
    else:
        d = jv.get(i); chk(d is not None, f'{i} not in JARVIS raw')
        if d is None: continue
        chk(r['formula'] == d['formula'], f'{i} formula')
        chk(close(r['Ef'], f(d['formation_energy_peratom']), 6e-5), f'{i} Ef')
        chk(close(r['hull'], f(d['ehull']), 6e-5), f'{i} hull')
        chk(close(r['rho'], f(d['density']), 6e-5), f'{i} rho')
        K, G = f(d['bulk_modulus_kv']), f(d['shear_modulus_gv'])
        if r['K'] is not None: chk(close(r['K'], K, 0.006) and close(r['G'], G, 0.006), f'{i} K/G')
        else: chk(K is None or G is None or not (0 < K < 1000 and 0 < G < 1000), f'{i} admissible JARVIS tensor was dropped')
    if r['K'] is not None:
        K, G = r['K'], r['G']
        chk(close(r['E'], 9 * K * G / (3 * K + G), 0.02 + 1e-3 * r['E']), f'{i} E')
        chk(-1 < r['nu'] < 0.5, f'{i} nu range')
    # independent processed DB
    if i in bn.index:
        b = bn.loc[i]; b = b.iloc[0] if isinstance(b, pd.DataFrame) else b
        chk(close(r['Ef'], f(b.formation_energy_per_atom), 1e-4), f'{i} Ef vs binaries_all')
        chk(close(r['rho'], f(b.density) if pd.notna(b.density) else None, 1e-4), f'{i} rho vs binaries_all')
        if r['K'] is not None: chk(close(r['K'], f(b.bulk_modulus_GPa), 0.01), f'{i} K vs binaries_all')
    else: bad.append(f'{i} missing from binaries_all')
print(f'compounds: {len(R)} rows checked against raw + binaries_all')

# ---- plausibility status, recomputed independently from the stated rules
from pymatgen.core import Composition
RU = C['meta']['rules']
def emod(e, kind):
    v = getattr(Element(e), kind); return None if v is None else float(v)
EL_K = [emod(e, 'bulk_modulus') for e in {x for p in pairs for x in (p['A'], p['B'])}]
chk(abs(RU['K_FLOOR'] - min(v for v in EL_K if v is not None)) < 1e-9, 'K floor')
T = [r for r in R if r['K'] is not None]
def _inc(e):
    E_, K_, G_ = (emod(e, k) for k in ('youngs_modulus', 'bulk_modulus', 'rigidity_modulus'))
    return None not in (E_, K_, G_) and abs(9 * K_ * G_ / (3 * K_ + G_) - E_) / E_ > 0.15
INC = {e for e in {x for p in pairs for x in (p['A'], p['B'])} if _inc(e)}
chk(sorted(INC) == RU['anchor_excluded'], f"anchor exclusion {sorted(INC)} vs {RU['anchor_excluded']}")
own = {}
for r in T:
    comp = Composition(r['formula']); fails = 0; made = 0
    for col, kind in (('K', 'bulk_modulus'), ('G', 'rigidity_modulus')):
        m = {str(e): (None if str(e) in INC else emod(str(e), kind)) for e in comp.elements}
        if None in m.values(): continue
        made += 1; x = {str(e): comp.get_atomic_fraction(e) for e in comp.elements}
        reuss = 1 / sum(x[e] / m[e] for e in m); voigt = sum(x[e] * m[e] for e in m)
        fails += not (reuss / RU['KF'] <= r[col] <= RU['KF'] * voigt)
    fails += r['K'] < RU['K_FLOOR']; fails += r['G'] / r['K'] < RU['GK_MIN']
    own[r['id']] = (fails, made)
grp = {}
for r in T: grp.setdefault((r['pair'], Composition(r['formula']).reduced_formula, r['sg']), []).append(r)
for r in T:
    fails, made = own[r['id']]
    for t in grp[(r['pair'], Composition(r['formula']).reduced_formula, r['sg'])]:
        if t['src'] == r['src']: continue
        made += 1
        if max(t['K'] / r['K'], r['K'] / t['K'], t['G'] / r['G'], r['G'] / t['G']) > RU['TWIN'] and not (own[t['id']][0] and not own[r['id']][0]):
            fails += 1; break
    exp = 'flag' if fails else 'ok' if made else 'unchecked'
    chk(r['chk'] == exp, f"{r['id']} status {r['chk']} vs {exp}")
    chk((r['kflag'] is not None) == (exp == 'flag'), f"{r['id']} kflag text")
for r in R:
    if r['K'] is None: chk(r['chk'] is None and r['kflag'] is None, f"{r['id']} status without tensor")
print(f'plausibility status: {len(T)} tensors recomputed')

# ---- dft_by_system elastic reference must be a shipped admissible compound, values identical
byid = {r['id']: r for r in R}
DS = json.load(open(D / 'dft_by_system.json')); ne = 0
for k, v in DS.items():
    e = v.get('elastic')
    if not e: continue
    ne += 1; r = byid.get(e['id']); chk(r is not None and r['K'] is not None and r['pair'] == k and r['chk'] == 'ok', f'{k} elastic ref {e["id"]}')
    if r: chk(close(e['bulk_GPa'], r['K'], 0.05 + 1e-9) and close(e['young_GPa'], r['E'], 0.05 + 1e-9) and close(e['rho'], r['rho'], 5e-4 + 1e-9), f'{k} elastic values')
print(f'dft_by_system: {ne} elastic references checked')

# ---- elements via pymatgen Element API (unit-aware)
E = json.load(open(D / 'ashby_elements.json'))['el']
UNIT = {'rho': ('density_of_solid', 'g cm^-3'), 'E': ('youngs_modulus', 'GPa'), 'K': ('bulk_modulus', 'GPa'),
        'G': ('rigidity_modulus', 'GPa'), 'kappa': ('thermal_conductivity', 'W m^-1 K^-1'),
        'res': ('electrical_resistivity', 'ohm cm'), 'cs': ('velocity_of_sound', 'm s^-1'),
        'Tm': ('melting_point', 'K'), 'Tb': ('boiling_point', 'K'), 'Vm': ('molar_volume', 'cm^3 mol^-1'),
        'HB': ('brinell_hardness', 'MPa'), 'HV': ('vickers_hardness', 'MPa')}
for s, r in E.items():
    el = Element(s)
    for k, (attr, u) in UNIT.items():
        v = getattr(el, attr)
        ref = None if v is None else float(v.to(u)) * (1e6 if k == 'res' else 1)   # ohm cm -> micro-ohm cm
        chk(close(r[k], ref, 1e-6 * max(1, abs(ref or 0))), f'{s} {k}: {r[k]} vs {ref}')
    cte = el.coefficient_of_linear_thermal_expansion
    chk(close(r['cte'], None if cte is None else float(cte) * 1e6, 1e-6), f'{s} cte')
    chk(close(r['nu'], el.poissons_ratio, 1e-9), f'{s} nu')
    chk(r['block'] == el.block, f'{s} block')
import re
wt = (RAW / 'prices/wikipedia_prices_oldid1387559755.wikitext').read_text()
P = {}
for blk in wt.split('\n|-'):
    line = next((l for l in blk.split('\n') if re.match(r'^\|\s*\d+\s*\|\|', l)), None)
    if line is None: continue
    cells = [c.strip() for c in line.lstrip('|').split('||')]
    if len(cells) < 8 or not cells[0].isdigit() or cells[1] in P: continue
    nums = re.findall(r'val\|([0-9.]+)', cells[5]); yr = cells[7][:4]
    if nums and yr.isdigit(): P[cells[1]] = ([float(n) for n in nums], int(yr))
for s_, r in E.items():
    if s_ not in P: chk(r['price'] is None, f'{s_} price without source'); continue
    v, yr = P[s_]
    chk(abs(r['price'] - sum(v) / len(v)) <= 1e-6 * r['price'] and r['price_year'] == yr, f'{s_} price {r["price"]} vs {v} {yr}')
print(f'elements: {len(E)} checked via pymatgen Element API + price snapshot')

# ---- site elemental layer equals the cited values; props are exact min/max/mean
EL = json.load(open(D / 'elements.json'))
for s, r in E.items():
    chk(EL[s]['density'] == r['rho'] and EL[s]['youngs_modulus_GPa'] == r['E'] and EL[s]['Price_USD_kg'] == r['price'], f'{s} elements.json')
AX = json.load(open(D / 'property_axes.json'))
chk(not any('UTS_MPa' in r for r in EL.values()) and 'UTS_MPa' not in AX, 'uncited UTS still shipped')
for p in pairs:
    for ax in AX:
        a, b = EL[p['A']].get(ax), EL[p['B']].get(ax); pr = p['props'].get(ax)
        if a is None or b is None: chk(pr is None, f'{p["pair"]} {ax} prop without both elements'); continue
        chk(pr == {'min': round(min(a, b), 3), 'max': round(max(a, b), 3), 'mean': round((a + b) / 2, 3)}, f'{p["pair"]} {ax} prop')
print(f'pairs.json props: {len(pairs)} systems x {len(AX)} axes checked')

json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), compounds=len(R), tensors=len(T), elements=len(E),
               systems=len(pairs), elastic_refs=ne, date=__import__('datetime').date.today().isoformat()),
          open(D / 'ashby_verify.json', 'w'), indent=1)
if bad:
    print(f'FAIL: {len(bad)} mismatches'); [print('  ', b) for b in bad[:40]]; sys.exit(1)
print('PASS: zero mismatches')
