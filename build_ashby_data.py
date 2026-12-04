#!/usr/bin/env python3
"""build_ashby_data.py -- data layer for the Ashby chart, every value traced to a raw file.

Writes (public/data/):
  ashby_compounds.json  one row per DFT compound (Materials Project + JARVIS-DFT) in the site's 970 systems.
        Coordinates of a point all come from the SAME database entry (density, moduli, Ef, hull).
        MP  : data/raw/mp/summary_metal_binaries.json + elasticity_metal_binaries.json (K, G = Voigt-Reuss-Hill)
        JARVIS: data/raw/jarvis/jarvis_metal_binaries.json (K, G = Voigt averages bulk_modulus_kv / shear_modulus_gv)
        OQMD rows carry no density or moduli and are not in this layer.
        Elastic tensors are kept only when physically admissible (every rejection counted in meta.filters):
          K > 0, G > 0, K, G < 1000 GPa, and for MP the Hill bounds K_V >= K_R > 0, G_V >= G_R > 0.
        E and nu are recomputed from (K, G) by isotropic relations and, for MP, checked against the stored
        homogeneous_poisson. Hull distance and 'stable' refer to the entry's OWN database (not comparable across DBs).
  ashby_elements.json   per-element tabulated properties for the 69 elements of the site:
        pymatgen <version> periodic_table.json (a compilation, largely WebElements), units converted explicitly;
        prices from the Wikipedia 'Prices of chemical elements' snapshot in data/raw/prices (oldid in README);
        cross-checks (melting point vs MAGPIE/JARVIS, isotropic E = 9KG/(3K+G) consistency, the earlier
        uncited site table) are written as flags, never used to alter a value.
It also rewrites the elemental part of the site (elements.json density / modulus / price; pairs.json props) from the
same cited sources, replacing the earlier hand-typed tables of build_property_layer.py.

Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_ashby_data.py
"""
import json, gzip, csv, math
from pathlib import Path
from collections import Counter
import importlib.metadata as md
import pymatgen.core as pmg
from pymatgen.core import Composition

HERE = Path(__file__).resolve().parent
NC = HERE.parent
RAW = NC / 'data/raw'
DATA = HERE / 'public/data'
PAIRS = json.load(open(DATA / 'pairs.json'))
SYS = {frozenset((p['A'], p['B'])): p['pair'] for p in PAIRS}


def num(x):
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) else None


def iso(K, G):
    return 9 * K * G / (3 * K + G), (3 * K - 2 * G) / (2 * (3 * K + G))


filt = Counter()
VR_MAX = 2.0     # Voigt/Reuss bound ratio above which the compliance is near-singular and the Hill mean is not meaningful
KF = 3.0         # plausibility: K outside [K_Reuss/KF, KF*K_Voigt] of the constituent elements' tabulated K -> flagged
COLS = ['pair', 'formula', 'src', 'id', 'sg', 'Ef', 'hull', 'stable', 'rho', 'K', 'G', 'E', 'nu', 'AU', 'gap', 'nat', 'dim', 'kflag', 'chk']
rows = []

# ------------------------------------------------------------------ Materials Project
el_mp = {e['material_id']: e for e in json.load(open(RAW / 'mp/elasticity_metal_binaries.json'))}
mp_ids = set()
for d in json.load(open(RAW / 'mp/summary_metal_binaries.json')):
    els = d.get('elements') or []
    pair = SYS.get(frozenset(els)) if len(set(els)) == 2 else None
    if pair is None: filt['mp_outside_site_systems'] += 1; continue
    mp_ids.add(d['material_id'])
    K = G = E = nu = AU = None
    e = el_mp.get(d['material_id'])
    if e:
        filt['mp_elastic_present'] += 1
        b, s = e.get('bulk_modulus') or {}, e.get('shear_modulus') or {}
        kv, kr, kh, gv, gr, gh = (num(b.get('voigt')), num(b.get('reuss')), num(b.get('vrh')),
                                  num(s.get('voigt')), num(s.get('reuss')), num(s.get('vrh')))
        if None in (kv, kr, kh, gv, gr, gh): filt['mp_elastic_rejected_missing'] += 1
        elif not (kr > 0 and gr > 0): filt['mp_elastic_rejected_reuss_nonpositive'] += 1
        elif not (kv >= kr - 1e-6 and gv >= gr - 1e-6): filt['mp_elastic_rejected_voigt_below_reuss'] += 1
        elif kv / kr > VR_MAX or gv / gr > VR_MAX: filt['mp_elastic_rejected_bounds_diverge'] += 1
        elif not (0 < kh < 1000 and 0 < gh < 1000): filt['mp_elastic_rejected_out_of_range'] += 1
        else:
            K, G = kh, gh; E, nu = iso(K, G); AU = num(e.get('universal_anisotropy'))
            hp = num(e.get('homogeneous_poisson'))
            if hp is not None and abs(hp - nu) > 0.01:
                filt['mp_elastic_rejected_poisson_mismatch'] += 1; K = G = E = nu = AU = None
            else: filt['mp_elastic_kept'] += 1
    sym = d.get('symmetry') or {}
    hull = num(d.get('energy_above_hull'))
    rows.append([pair, d.get('formula_pretty'), 'MP', d['material_id'], sym.get('symbol'),
                 num(d.get('formation_energy_per_atom')), hull, bool(d.get('is_stable')), num(d.get('density')),
                 K, G, E, nu, AU, num(d.get('band_gap')), d.get('nsites'), None, None, None])
filt['mp_elastic_orphan_ids'] = len(set(el_mp) - mp_ids)  # elastic docs whose material is outside the site systems

# ------------------------------------------------------------------ JARVIS-DFT
for d in json.load(open(RAW / 'jarvis/jarvis_metal_binaries.json')):
    try: els = {e.symbol for e in Composition(d['formula']).elements}
    except Exception: filt['jarvis_unparsable_formula'] += 1; continue
    pair = SYS.get(frozenset(els)) if len(els) == 2 else None
    if pair is None: filt['jarvis_outside_site_systems'] += 1; continue
    K, G = num(d.get('bulk_modulus_kv')), num(d.get('shear_modulus_gv'))
    E = nu = None
    if K is not None or G is not None:
        filt['jarvis_elastic_present'] += 1
        if K is None or G is None: filt['jarvis_elastic_rejected_missing'] += 1; K = G = None
        elif not (0 < K < 1000 and 0 < G < 1000): filt['jarvis_elastic_rejected_out_of_range'] += 1; K = G = None
        else: E, nu = iso(K, G); filt['jarvis_elastic_kept'] += 1
    hull = num(d.get('ehull'))
    rows.append([pair, d.get('formula'), 'JARVIS', d['jid'], d.get('spg_symbol'),
                 num(d.get('formation_energy_peratom')), hull, hull is not None and hull <= 0.001, num(d.get('density')),
                 K, G, E, nu, None, num(d.get('optb88vdw_bandgap')), d.get('nat'), d.get('dimensionality'), None, None])

# ---- plausibility of each kept tensor (flags only, nothing removed). Three independent checks:
#  K vs constituents: K within [K_Reuss/KF, KF*K_Voigt] of the elements' tabulated bulk moduli (pymatgen)
#  G vs constituents: same with the tabulated shear (rigidity) moduli
#  twin: the same compound (system, reduced formula, space-group symbol) in the OTHER database with an admissible
#        tensor; K and G must agree within a factor TWIN
# chk = 'flag' if any check fails, 'ok' if none fails and at least one could be made, 'unchecked' if none could be made.
from pymatgen.core import Element
TWIN = 2.0
_EM = {}
def emod(sym, attr):
    if (sym, attr) not in _EM:
        v = getattr(Element(sym), attr); _EM[sym, attr] = float(v) if v is not None else None
    return _EM[sym, attr]
ix = {c: i for i, c in enumerate(COLS)}
def _inconsistent(sym):   # tabulated E, K, G mutually inconsistent (same 15 % rule as the element flag)
    E_, K_, G_ = (emod(sym, a) for a in ('youngs_modulus', 'bulk_modulus', 'rigidity_modulus'))
    return None not in (E_, K_, G_) and abs(9 * K_ * G_ / (3 * K_ + G_) - E_) / E_ > 0.15
INCONS = sorted(e for e in {x for p in PAIRS for x in (p['A'], p['B'])} if _inconsistent(e))
def cmod(sym, attr):     # modulus usable as a constituent anchor: None when missing or from an inconsistent E/K/G set
    return None if sym in INCONS else emod(sym, attr)
red = {}
for r in rows:
    if r[ix['K']] is not None: red[id(r)] = Composition(r[1]).reduced_formula
twins = {}
for r in rows:
    if r[ix['K']] is not None: twins.setdefault((r[0], red[id(r)], r[ix['sg']]), []).append(r)
GK_MIN = 0.05   # G/K below this = near shear instability (the lowest values for elemental metals are about 0.1)
_kel = {e: emod(e, 'bulk_modulus') for e in {x for p in PAIRS for x in (p['A'], p['B'])}}
K_FLOOR_EL = min((v, e) for e, v in _kel.items() if v is not None)[1]; K_FLOOR = _kel[K_FLOOR_EL]
cons = {}       # id(row) -> (failures, n_checks_made) of the constituent checks
for r in rows:
    if r[ix['K']] is None: continue
    why, made = [], 0
    fc = Composition(r[1]).fractional_composition
    for col, attr, lab in (('K', 'bulk_modulus', 'K'), ('G', 'rigidity_modulus', 'G')):
        ms = [(float(x), cmod(str(e), attr)) for e, x in fc.items()]
        if any(m is None for _, m in ms): filt[f'chk_{lab}_constituent_not_possible'] += 1; continue
        made += 1; lo = 1 / sum(x / m for x, m in ms) / KF; hi = KF * sum(x * m for x, m in ms)
        if not (lo <= r[ix[col]] <= hi):
            why.append(f'{lab} {r[ix[col]]:.1f} GPa outside [{lo:.0f}, {hi:.0f}] set by the constituent elements'); filt[f'chk_{lab}_constituent_fail'] += 1
        else: filt[f'chk_{lab}_constituent_pass'] += 1
    if r[ix['K']] < K_FLOOR:   # necessary conditions: they can fail a tensor but never vouch for one (no `made`)
        why.append(f'K {r[ix["K"]]:.2f} GPa below the softest element in the set ({K_FLOOR_EL}, {K_FLOOR:g} GPa)'); filt['chk_K_floor_fail'] += 1
    if r[ix['G']] / r[ix['K']] < GK_MIN:
        why.append(f'G/K = {r[ix["G"]] / r[ix["K"]]:.3f} < {GK_MIN}: near shear instability'); filt['chk_GK_fail'] += 1
    else: filt['chk_GK_pass'] += 1
    cons[id(r)] = (why, made)
for r in rows:
    if r[ix['K']] is None: continue
    why, made = list(cons[id(r)][0]), cons[id(r)][1]
    tw = [t for t in twins[(r[0], red[id(r)], r[ix['sg']])] if t[2] != r[2]]
    if tw:
        made += 1
        dis = [t for t in tw if max(t[ix['K']] / r[ix['K']], r[ix['K']] / t[ix['K']], t[ix['G']] / r[ix['G']], r[ix['G']] / t[ix['G']]) > TWIN]
        # a disagreement is blamed on the twin when the twin fails a constituent / G/K check and this entry fails none
        blame_me = [t for t in dis if not (cons[id(t)][0] and not cons[id(r)][0])]
        if blame_me:
            t = blame_me[0]; why.append(f'disagrees with {t[2]} {t[3]} (same formula and space group): K {t[ix["K"]]:.1f}, G {t[ix["G"]]:.1f} GPa'); filt['chk_twin_disagree'] += 1
        elif dis: filt['chk_twin_disagree_blamed_on_twin'] += 1
        else: filt['chk_twin_agree'] += 1
    else: filt['chk_twin_none'] += 1
    r[ix['kflag']] = '; '.join(why) or None
    r[ix['chk']] = 'flag' if why else 'ok' if made else 'unchecked'
    filt[f'status_{r[ix["chk"]]}'] += 1

RND = dict(Ef=4, hull=4, rho=4, K=2, G=2, E=2, nu=4, AU=3, gap=3)
for r in rows:
    for k, nd in RND.items():
        i = COLS.index(k)
        if r[i] is not None: r[i] = round(r[i], nd)
n_el = sum(r[COLS.index('K')] is not None for r in rows)
meta = dict(
    sources={'MP': 'data/raw/mp/summary_metal_binaries.json + elasticity_metal_binaries.json (harvest 2026-06-14); K, G Voigt-Reuss-Hill',
             'JARVIS': 'data/raw/jarvis/jarvis_metal_binaries.json (dft_3d, harvest 2026-06-14); K, G Voigt (kv, gv)'},
    rules={'VR_MAX': VR_MAX, 'KF': KF, 'TWIN': TWIN, 'GK_MIN': GK_MIN, 'K_FLOOR': K_FLOOR, 'K_FLOOR_EL': K_FLOOR_EL, 'anchor_excluded': INCONS},
    definitions={'E': '9KG/(3K+G), GPa', 'nu': '(3K-2G)/(2(3K+G))', 'stable': 'hull <= 1 meV/atom in the entry\'s own database',
                 'AU': 'MP universal anisotropy index', 'rho': 'g/cm3 of the relaxed DFT cell'},
    filters=dict(sorted(filt.items())), n_rows=len(rows), n_elastic=n_el,
    n_by_source=dict(Counter(r[2] for r in rows)), n_systems=len({r[0] for r in rows}))
json.dump(dict(meta=meta, cols=COLS, rows=rows), open(DATA / 'ashby_compounds.json', 'w'), separators=(',', ':'))
print('ashby_compounds.json:', json.dumps(meta['n_by_source']), 'elastic', n_el, 'systems', meta['n_systems'])
print('  filters', json.dumps(meta['filters']))

# ------------------------------------------------------------------ elements
PT = json.load(gzip.open(Path(pmg.__file__).parent / 'periodic_table.json.gz'))
U = PT['_unit']
EL = json.load(open(DATA / 'elements.json'))
SYMS = [s for s, v in EL.items() if v.get('has_data')]
# (key, pymatgen field, expected pymatgen unit, factor to site unit, site unit, label)
SPEC = [('rho', 'Density of solid', 'kg m^-3', 1e-3, 'g/cm³', 'Density'),
        ('E', 'Youngs modulus', 'GPa', 1, 'GPa', "Young's modulus"),
        ('K', 'Bulk modulus', 'GPa', 1, 'GPa', 'Bulk modulus'),
        ('G', 'Rigidity modulus', 'GPa', 1, 'GPa', 'Shear modulus'),
        ('nu', 'Poissons ratio', None, 1, '', "Poisson's ratio"),
        ('kappa', 'Thermal conductivity', 'W m^-1 K^-1', 1, 'W/m·K', 'Thermal conductivity'),
        ('res', 'Electrical resistivity', 'ohm m', 1e8, 'µΩ·cm', 'Electrical resistivity'),
        ('cte', 'Coefficient of linear thermal expansion', 'K^-1', 1e6, '10⁻⁶/K', 'Thermal expansion'),
        ('HB', 'Brinell hardness', 'MPa', 1, 'MPa', 'Brinell hardness'),
        ('HV', 'Vickers hardness', 'MPa', 1, 'MPa', 'Vickers hardness'),
        ('mohs', 'Mineral hardness', None, 1, 'Mohs', 'Mohs hardness'),
        ('cs', 'Velocity of sound', 'm s^-1', 1, 'm/s', 'Sound velocity'),
        ('Tm', 'Melting point', 'K', 1, 'K', 'Melting point'),
        ('Tb', 'Boiling point', 'K', 1, 'K', 'Boiling point'),
        ('Vm', 'Molar volume', 'cm^3 mol^-1', 1, 'cm³/mol', 'Molar volume')]
for k, f, u, *_ in SPEC:
    assert U.get(f) == u, (f, U.get(f), u)          # unit stated by pymatgen must be the one converted from

import re
WIKI = RAW / 'prices/wikipedia_prices_oldid1387559755.wikitext'   # action=raw of that revision, fetched 2026-12-04
def _vals(cell): return [float(a) * (10 ** int(e) if e else 1) for a, e in re.findall(r'\{\{val\|([0-9.]+)(?:\|e=(-?\d+))?[^}]*\}\}', cell)]
price = {}
for L in WIKI.read_text().splitlines():
    m = re.match(r'^\|\s*(\d+)\s*\|\|\s*([A-Z][a-z]?)\s*\|\|(.*)', L)
    if not m or m.group(2) in price: continue          # first row per symbol = the element row (isotope rows follow)
    c = [x.strip() for x in m.group(3).split('||')]
    if len(c) < 7: continue                              # 'Not traded' / 'No reliable price' rows
    v = _vals(c[3]); y = re.match(r'\d{4}', c[5])
    if not v or not y: continue
    src = re.split(r'<ref|\{\{', c[6])[0].replace('[[', '').replace(']]', '').strip()
    price[m.group(2)] = dict(v=v, year=int(y.group(0)), src=src)
import subprocess   # the retired hand-typed table, read from the last commit that had it (comparison flags only)
old_src = subprocess.check_output(['git', 'show', '148f3cc:build_property_layer.py'], cwd=HERE, text=True)
def legacy(name):
    i = old_src.index(name + ' = {'); return eval(old_src[i + len(name) + 3: old_src.index('}', i) + 1])
OLD = {'rho': legacy('DENS'), 'E': legacy('YOUNG')}

out, flags = {}, Counter()
for s in SYMS:
    rec = {}
    for k, f, u, fac, *_ in SPEC:
        v = num(PT[s].get(f))
        rec[k] = None if v is None else float(f'{v * fac:.6g}')
    fl = []
    if s in price:
        v = price[s]['v']; rec['price'] = float(f'{sum(v) / len(v):.6g}'); rec['price_year'] = price[s]['year']
        rec['price_range'] = '–'.join(f'{x:g}' for x in v) if len(v) > 1 else None; rec['price_src'] = price[s]['src']
    else: rec['price'] = rec['price_year'] = rec['price_range'] = rec['price_src'] = None
    if rec['E'] and rec['rho']: rec['E_rho'] = float(f"{rec['E'] / rec['rho']:.4g}")
    else: rec['E_rho'] = None
    # cross-checks -> flags (values never altered)
    for ref, lab in (('MAGPIE_MeltingT', 'MAGPIE'), ('JARVIS_mp', 'JARVIS')):
        r = num(EL[s].get(ref))
        if rec['Tm'] and r and abs(r - rec['Tm']) > max(10, 0.02 * rec['Tm']):
            fl.append(dict(keys=['Tm'], text=f'Tm {rec["Tm"]:g} K vs {lab} {r:g} K')); flags['Tm_disagree'] += 1
    if rec['E'] and rec['K'] and rec['G']:
        Ei = 9 * rec['K'] * rec['G'] / (3 * rec['K'] + rec['G'])
        if abs(Ei - rec['E']) / rec['E'] > 0.15:
            fl.append(dict(keys=['E', 'K', 'G', 'nu', 'E_rho'], text=f'tabulated E {rec["E"]:g}, K {rec["K"]:g}, G {rec["G"]:g} GPa are mutually inconsistent: 9KG/(3K+G) = {Ei:.0f} GPa')); flags['E_isotropic_inconsistent'] += 1
    for k in ('rho', 'E'):
        o = OLD[k].get(s)
        if o is not None and (rec[k] is None or abs(o - rec[k]) / o > 0.01):
            fl.append(dict(keys=[k, 'E_rho'], text=f'{k} {rec[k]} vs {o} in the uncited table an earlier site version used')); flags[f'{k}_vs_old_table'] += 1
    rec['flags'] = fl
    rec['block'] = pmg.Element(s).block
    out[s] = rec

emeta = dict(source=f'pymatgen {md.version("pymatgen")} periodic_table.json (compilation, largely WebElements)',
             price_source='Wikipedia, Prices of chemical elements, oldid 1387559755 (raw wikitext fetched 2026-12-04, parsed directly); range midpoints; each row cites its primary source',
             axes={k: dict(label=lab, unit=unit) for k, f, u, fac, unit, lab in SPEC} |
                  {'price': dict(label='Price', unit='USD/kg'), 'E_rho': dict(label='Specific stiffness E/ρ', unit='GPa·cm³/g')},
             n={k: sum(out[s][k] is not None for s in SYMS) for k in [x[0] for x in SPEC] + ['price', 'E_rho']},
             flags=dict(flags))
json.dump(dict(meta=emeta, el=out), open(DATA / 'ashby_elements.json', 'w'), separators=(',', ':'))
print('ashby_elements.json:', len(out), 'elements; coverage', json.dumps(emeta['n']))
print('  flags', json.dumps(emeta['flags']))

# ------------------------------------------------------------------ site elemental layer from the same cited sources
for s in SYMS:
    r = EL[s]; o = out[s]
    r['density'], r['youngs_modulus_GPa'] = o['rho'], o['E']
    r['specific_stiffness'] = o['E_rho']
    r['Price_USD_kg'] = o['price']
    r['log10_Price_USD_kg'] = round(math.log10(o['price']), 4) if o['price'] else None
for r in EL.values():   # tensile strength had no traceable source: removed from the site
    r.pop('UTS_MPa', None); r.pop('log10_UTS_MPa', None)
json.dump(EL, open(DATA / 'elements.json', 'w'), separators=(',', ':'))
PG = json.load(open(DATA / 'property_groups.json'))
PG = {("Market (price)" if g == "Mechanical & Market" else g): [k for k in v if k not in ("UTS_MPa", "log10_UTS_MPa")] for g, v in PG.items()}
json.dump(PG, open(DATA / 'property_groups.json', 'w'), indent=2, ensure_ascii=False)
AX = json.load(open(DATA / 'property_axes.json'))
for p in PAIRS:
    props = {}
    for ax in AX:
        va, vb = num(EL[p['A']].get(ax)), num(EL[p['B']].get(ax))
        if va is None or vb is None: continue
        props[ax] = {'min': round(min(va, vb), 3), 'max': round(max(va, vb), 3), 'mean': round((va + vb) / 2, 3)}
    p['props'] = props
json.dump(PAIRS, open(DATA / 'pairs.json', 'w'), separators=(',', ':'))
print('elements.json / pairs.json props refreshed from pymatgen + Wikipedia snapshot')
