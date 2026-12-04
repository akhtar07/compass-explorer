#!/usr/bin/env python3
"""build_mpea_data.py -- measured multicomponent (multi-principal-element) alloys, row by row, from pinned raw files.

1. Borg et al., Sci. Data 7, 430 (2020), doi:10.1038/s41597-020-00768-9; data doi:10.6084/m9.figshare.12642953 (CC BY 4.0).
   data/raw/borg_mpea/MPEA_dataset.csv: nominal composition, microstructure, processing, hardness, yield / ultimate
   strength, elongation, test type and temperature, source DOI per row (includes Gorsse 2018 and Couzinie 2018).
2. Machaka et al., Data in Brief 38, 107346 (2021); data doi:10.17632/7fhwrgfh2s.3 (CC BY 4.0).
   data/raw/machaka_hea/HEA_Phase_DataSet_v1d.csv: composition, observed phases, synthesis route, heat treatment,
   source DOI per row.
Rows are kept as published (one per measurement or condition); nothing is merged or averaged.
Writes public/data/mpea.json; verify_mpea_data.py re-reads both files independently.
"""
import json, hashlib, re, math, datetime
from pathlib import Path
import pandas as pd

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / 'data/raw'
FB, FM = RAW / 'borg_mpea/MPEA_dataset.csv', RAW / 'machaka_hea/HEA_Phase_DataSet_v1d.csv'
SHA = {FB: 'c5504d93fd324d1be26cf814d0694ee9ee95578d68a0b38aba6813b939fa2c5d',
       FM: 'e4bafd645cd3b1b58953e350d479f1ad60c63588a883d0ae9d8651d2c96eeb12'}
for f, h in SHA.items(): assert hashlib.sha256(f.read_bytes()).hexdigest() == h, f

def num(v):
    if v is None or (isinstance(v, float) and math.isnan(v)): return None
    try: return float(v)
    except (TypeError, ValueError): return None
def txt(v):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else str(v).strip() or None
def norm(c):
    t = sum(c.values()); return {k: round(v / t, 6) for k, v in sorted(c.items()) if v > 0}

rows = []
B = pd.read_csv(FB)
for r in B.to_dict('records'):
    c = {}
    for tok in str(r['FORMULA']).split():
        m = re.fullmatch(r'([A-Z][a-z]?)([0-9.]+)', tok); assert m, (r['FORMULA'], tok)
        c[m.group(1)] = c.get(m.group(1), 0) + float(m.group(2))
    rows.append(dict(s='B', f=str(r['FORMULA']), c=norm(c), ph=txt(r['PROPERTY: Microstructure']), cls=txt(r['PROPERTY: BCC/FCC/other']),
                     proc=txt(r['PROPERTY: Processing method']), test=txt(r['PROPERTY: Type of test']),
                     T=num(r['PROPERTY: Test temperature ($^\\circ$C)']), HV=num(r['PROPERTY: HV']), YS=num(r['PROPERTY: YS (MPa)']),
                     UTS=num(r['PROPERTY: UTS (MPa)']), el=num(r['PROPERTY: Elongation (%)']), E=num(r['PROPERTY: Exp. Young modulus (GPa)']),
                     rho=num(r['PROPERTY: Exp. Density (g/cm$^3$)']), doi=txt(r['REFERENCE: doi']), yr=num(r['REFERENCE: year'])))
M = pd.read_csv(FM, encoding='latin-1')
ELS = list(M.columns[2:27])
for r in M.to_dict('records'):
    c = {e: float(r[e]) for e in ELS if num(r[e])}
    rows.append(dict(s='M', f=txt(r['Alloy ']), c=norm(c), ph=txt(r['Phases']), micro=txt(r['Microstructure']),
                     route=txt(r['Sythesis_Route']), hom=num(r['Homogenization_Temp']), ann=num(r['Annealing_Temp']),
                     anntime=num(r['Annealing_Time_(min)']), hcw=txt(r['Hot-Cold_Working']), doi=txt(r['References'])))
n_empty = sum(1 for r in rows if not r['c'])   # blank lines in the source csv
rows = [r for r in rows if r['c']]
for r in rows:
    r['k'] = '-'.join(r['c'])
    for k in [k for k, v in r.items() if v is None]: del r[k]
nel = {}
for r in rows: nel[len(r['c'])] = nel.get(len(r['c']), 0) + 1
meta = dict(built=datetime.date.today().isoformat(),
            sources=dict(
                B=dict(cite='C. K. H. Borg et al., Expanded dataset of mechanical properties and observed phases of multi-principal element alloys, Sci. Data 7, 430 (2020), doi:10.1038/s41597-020-00768-9',
                       data='doi:10.6084/m9.figshare.12642953', license='CC BY 4.0', file=str(FB.relative_to(HERE.parent)), sha256=SHA[FB],
                       note='nominal compositions; includes the Gorsse 2018 and Couzinie 2018 compilations; calculated density and modulus columns not used'),
                M=dict(cite='R. Machaka et al., Machine learning-based prediction of phases in high-entropy alloys: a data article, Data in Brief 38, 107346 (2021), doi:10.1016/j.dib.2021.107346',
                       data='doi:10.17632/7fhwrgfh2s.3', license='CC BY 4.0', file=str(FM.relative_to(HERE.parent)), sha256=SHA[FM],
                       note='phase classes as published: BCC_SS, FCC_SS, FCC_PLUS_BCC, Im (intermetallic-containing); AC arc-cast, PM powder metallurgy')),
            n_rows=len(rows), n_blank_source_rows=n_empty, n_by_source={s: sum(r['s'] == s for r in rows) for s in 'BM'},
            n_by_elements={str(k): v for k, v in sorted(nel.items())}, n_alloys=len({(r['k'], tuple(r['c'].values())) for r in rows}))
json.dump(dict(meta=meta, rows=rows), open(HERE / 'public/data/mpea.json', 'w'), separators=(',', ':'))
print(meta['n_rows'], meta['n_by_source'], meta['n_by_elements'], 'distinct compositions', meta['n_alloys'])
