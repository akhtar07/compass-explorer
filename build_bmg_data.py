#!/usr/bin/env python3
"""build_bmg_data.py -- measured metallic-glass compositions, row by row, from pinned raw files.

1. Afflerbach et al., data doi:10.6084/m9.figshare.15160197 (CC BY 4.0, DataCite), for Chem. Mater. 2022,
   doi:10.1021/acs.chemmater.1c03542.  data/raw/afflerbach_bmg/BMG_master_V2.xlsx, sheet 'BMG_v1.0.csv':
   glass transition Tg, crystallisation onset Tx, liquidus Tl (K), critical casting thickness Dmax (mm),
   critical cooling rate Rc (K/s) where given, source DOI per row.  Derived columns (Trg, gamma, omega, ...) not used;
   they are recomputable from Tg, Tx, Tl.  Sheet2 (no provenance) and the *_AM / *prediction* files (model output)
   are not used.
2. Morgan, Schultz, Voyles, Szlufarska, Francis, Afflerbach, data doi:10.6084/m9.figshare.14171255 (CC BY 4.0,
   DataCite).  data/raw/schultz_bmg/GB_2_data.csv: composition and Dmax (mm); no per-row source.  The engineered
   temperature-ratio columns are not used.  data/raw/schultz_bmg/full_data.csv (same record, same 747 rows in the same
   order, asserted): the three temperatures.  Its headers are tx, tg, tl, but the columns are rotated: the site reads
   tx as Tg, tl as Tx and tg as Tl (COLMAP).  Evidence, recomputed and asserted below: as labelled, Tg >= Tx in almost
   every row and no shared composition matches Afflerbach within 1 K; under COLMAP, and only under it, Tg < Tx < Tl
   holds in all but a few rows and most shared compositions match.  The two datasets share authors, so the match
   identifies the columns; it is not independent agreement.
Values are kept as published, except that the three full_data.csv columns are relabelled as above; nothing is merged.  Writes public/data/bmg.json; verify_bmg_data.py re-reads both files
independently (openpyxl and the csv module).
"""
import json, hashlib, re, math, datetime
from pathlib import Path
import pandas as pd

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw'
FA, FS, FF = RAW / 'afflerbach_bmg/BMG_master_V2.xlsx', RAW / 'schultz_bmg/GB_2_data.csv', RAW / 'schultz_bmg/full_data.csv'
SHA = {FA: '8b7a2c284aad7d8197f2b70e506f1334afbe5326f2854efd6f973c3aa7cc82d0',
       FS: '182e02960b78c5cfe80236e93fe90753cef90d1aa1cab0a537d7179b47f409e9',
       FF: '51cee3c7d7b3f1c0014fb6278e951ab557903dff572f65d80d021bdc5ebd4b41'}
COLMAP = {'Tg': 'tx', 'Tx': 'tl', 'Tl': 'tg'}   # site field <- full_data.csv header (see docstring)
for f, h in SHA.items(): assert hashlib.sha256(f.read_bytes()).hexdigest() == h, f
TOK = re.compile(r'([A-Z][a-z]?)([0-9]*\.?[0-9]*)')
IMPLICIT = []   # formulas with an element written without a count (chemical-formula convention: count 1)

def parse(s):
    s = str(s).replace(' ', '')
    toks = TOK.findall(s); assert ''.join(a + b for a, b in toks) == s, ('unparsed formula', s)
    c = {}
    if any(x == '' for _, x in toks): IMPLICIT.append(s)
    for e, x in toks: c[e] = c.get(e, 0) + (float(x) if x else 1.0)
    return c
def num(v):
    if v is None or (isinstance(v, float) and math.isnan(v)): return None
    try: return float(v)
    except (TypeError, ValueError): return None
def norm(c):
    t = sum(c.values()); return {k: round(v / t, 6) for k, v in sorted(c.items()) if v > 0}

rows = []
A = pd.read_excel(FA, sheet_name='BMG_v1.0.csv')
for r in A.to_dict('records'):
    rows.append(dict(s='A', f=str(r['formula']).strip(), c=norm(parse(r['formula'])), Tg=num(r['Tg (K)']), Tx=num(r['Tx (K)']),
                     Tl=num(r['Tl (K)']), Dmax=num(r['Dmax (mm)']), Rc=num(r['Rc (K/s)']), doi=str(r['REFERENCE: doi']).strip() or None))
S = pd.read_csv(FS); F = pd.read_csv(FF, usecols=['composition', 'tx', 'tg', 'tl', 'dmax'])
assert len(S) == len(F) and (S['composition'] == F['composition']).all() and (S['dmax'] == F['dmax']).all(), 'full_data.csv rows do not align'
for r, t in zip(S.to_dict('records'), F.to_dict('records')):
    rows.append(dict(s='S', f=str(r['composition']).strip(), c=norm(parse(r['composition'])),
                     **{k: num(t[h]) for k, h in COLMAP.items()}, Dmax=num(r['dmax'])))
# evidence for COLMAP: every assignment of the three headers, scored on ordering and on Afflerbach rows of the same composition
import itertools
_key = lambda r: (r['k'], tuple(round(x, 4) for x in r['c'].values()))
for r in rows: r['k'] = '-'.join(r['c'])
_aT = {}
for r in rows:
    if r['s'] == 'A' and all(r[k] is not None for k in ('Tg', 'Tx', 'Tl')): _aT.setdefault(_key(r), []).append((r['Tg'], r['Tx'], r['Tl']))
perm = {}
for p in itertools.permutations(('tx', 'tg', 'tl')):
    tg_, tx_, tl_ = (F[h].to_numpy(float) for h in p)
    sh = [(i, _aT[_key(r)]) for i, r in enumerate([q for q in rows if q['s'] == 'S']) if _key(r) in _aT]
    m = sum(any(all(abs(u - v) <= 1 for u, v in zip((tg_[i], tx_[i], tl_[i]), t)) for t in T) for i, T in sh)
    perm[','.join(p)] = dict(ordered=int(((tg_ < tx_) & (tx_ < tl_)).sum()), match_1K=int(m), n_shared=len(sh))
_best = max(perm, key=lambda k: (perm[k]['match_1K'], perm[k]['ordered']))
assert _best == ','.join(COLMAP[k] for k in ('Tg', 'Tx', 'Tl')), perm
assert perm['tg,tx,tl']['match_1K'] == 0 and sorted(v['match_1K'] for v in perm.values())[-2] == 0, perm
assert perm[_best]['ordered'] >= 0.99 * len(F) and perm[_best]['match_1K'] >= 0.9 * perm[_best]['n_shared'], perm[_best]
def flags(r):   # published values are kept; inconsistent temperatures are flagged and the site does not derive dTx / Trg
    g, x, l = r.get('Tg'), r.get('Tx'), r.get('Tl'); out = []
    if g is not None and x is not None and not g < x: out.append('Tg>=Tx')
    if x is not None and l is not None and not x < l: out.append('Tx>=Tl')
    if g is not None and l is not None and not g < l: out.append('Tg>=Tl')
    if any(v is not None and v <= 300 for v in (g, x, l)): out.append('T<=300K')
    return out or None
for r in rows:
    r['k'] = '-'.join(r['c']); r['flag'] = flags(r)
    for k in [k for k, v in r.items() if v is None]: del r[k]
for f in set(IMPLICIT):   # implicit count 1 must close the formula to 100 at.%
    assert abs(sum(float(x) if x else 1.0 for _, x in TOK.findall(f)) - 100) < 0.01, ('implicit count does not total 100', f)
nel = {}
for r in rows: nel[len(r['c'])] = nel.get(len(r['c']), 0) + 1
key = lambda r: (r['k'], tuple(round(x, 4) for x in r['c'].values()))
ka, ks = {key(r) for r in rows if r['s'] == 'A'}, {key(r) for r in rows if r['s'] == 'S'}
dA = {}; dS = {}
for r in rows:
    if 'Dmax' in r: (dA if r['s'] == 'A' else dS).setdefault(key(r), []).append(r['Dmax'])
both_d = [(dA[k], dS[k]) for k in dA.keys() & dS.keys()]
same_d = sum(1 for a, b in both_d if set(a) & set(b))
meta = dict(built=datetime.date.today().isoformat(),
            sources=dict(
                A=dict(cite='B. Afflerbach et al., Machine learning prediction of the critical cooling rate for metallic glasses from expanded datasets and elemental features, Chem. Mater. 34, 2945 (2022), doi:10.1021/acs.chemmater.1c03542',
                       data='doi:10.6084/m9.figshare.15160197', license='CC BY 4.0', file=str(FA.relative_to(HERE.parent)), sha256=SHA[FA],
                       sheet='BMG_v1.0.csv',
                       note='measured Tg, Tx, Tl (K), Dmax (mm), Rc (K/s) with the source DOI of each row; derived columns, Sheet2 and model-prediction files not used'),
                S=dict(cite='D. Morgan, L. Schultz, P. Voyles, I. Szlufarska, C. Francis, B. Afflerbach, Exploration of characteristic temperature contributions to metallic glass forming ability (dataset, 2021)',
                       data='doi:10.6084/m9.figshare.14171255', license='CC BY 4.0', file=str(FS.relative_to(HERE.parent)), sha256=SHA[FS],
                       note='composition and Dmax (mm); no per-row source; engineered feature columns not used',
                       temps=dict(file=str(FF.relative_to(HERE.parent)), sha256=SHA[FF], data_file_id=26709074, colmap=COLMAP,
                                  note='full_data.csv headers tx, tg, tl are rotated; read as Tg <- tx, Tx <- tl, Tl <- tg',
                                  permutations=perm))),
            n_rows=len(rows), n_by_source={s: sum(r['s'] == s for r in rows) for s in 'AS'},
            n_by_elements={str(k): v for k, v in sorted(nel.items())}, n_alloys=len(ka | ks), n_in_both=len(ka & ks),
            implicit_count_1=sorted(set(IMPLICIT)), n_flagged=sum('flag' in r for r in rows),
            dmax_both=dict(n=len(both_d), n_same=same_d),
            temps_both=dict(n=perm[_best]['n_shared'], n_match_1K=perm[_best]['match_1K']),
            n_filled={k: sum(k in r for r in rows) for k in ('Tg', 'Tx', 'Tl', 'Dmax', 'Rc')})
json.dump(dict(meta=meta, rows=rows), open(HERE / 'public/data/bmg.json', 'w'), separators=(',', ':'))
print('flagged', meta['n_flagged'], 'Dmax in both sources', meta['dmax_both']); print(meta['n_rows'], meta['n_by_source'], meta['n_by_elements'], 'distinct', meta['n_alloys'], 'in both', meta['n_in_both'], meta['n_filled'])
