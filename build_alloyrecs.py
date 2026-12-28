#!/usr/bin/env python3
"""build_alloyrecs.py -- composition-bearing conventional-alloy records for the multicomponent designer's measured-alloy search.

The designer's "measured alloys" table (mpea.json) holds multi-principal-element alloys only, so a dilute composition
such as Ti90Al5V5 found nothing. engmat.json already serves 379 records with a composition: 312 titanium alloys
(26 MIL-HDBK-5J tables, nominal wt.% from the alloy name; 286 published measurements of Salvador et al. 2021,
Zenodo 5727737, CC BY 4.0, formula in at.%) and 67 pure elements. This builder writes the 312 alloy records in the
form the designer searches (atomic fractions), without re-keying anything:

  public/data/alloyrecs.json
    rows[i] = {id, name, s: source key of engmat.json, c: {element: atomic fraction}, w: {element: mass fraction as in engmat.json},
               k: element system, cond, ph (phases as published), doi, sy / uts / E: the engmat property (v or lo-hi, basis)}
    meta.dilute = share of the served measured MPEA rows (mpea.json) whose largest atomic fraction exceeds the
                  dilute-alloy threshold: the composition range the empirical MPEA rules were scored on (multi.json hits).

Mass fraction -> atomic fraction with pymatgen atomic masses (the masses build_engmat.py used the other way).
The 67 pure-element records are not alloys and are left out (counted in meta).
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_alloyrecs.py   (from compass-app/)
"""
import json, datetime
from pathlib import Path
import importlib.metadata as md
from pymatgen.core import Element

HERE = Path(__file__).resolve().parent; DATA = HERE / 'public/data'
E = json.load(open(DATA / 'engmat.json')); M = json.load(open(DATA / 'mpea.json'))
DILUTE = 0.5          # largest atomic fraction above which an alloy is treated as dilute (one principal element)

rows, skipped = [], {}
for m in E['materials']:
    if not m.get('comp'): continue
    if m['family'] == 'element': skipped['pure element'] = skipped.get('pure element', 0) + 1; continue
    w = m['comp']; mol = {e: x / Element(e).atomic_mass for e, x in w.items() if x > 0}; tot = sum(mol.values())
    c = {e: round(v / tot, 6) for e, v in sorted(mol.items(), key=lambda t: -t[1])}
    r = dict(id=m['id'], name=m['name'], s=m['src'], fam=m['family'], c=c, w={e: w[e] for e in c}, k='-'.join(sorted(c)))
    if 'cond' in m: r['cond'] = m['cond']
    if m.get('phases'): r['ph'] = m['phases']
    if m.get('doi'): r['doi'] = m['doi']
    if m.get('kind'): r['kind'] = m['kind']
    for p in ('sy', 'uts', 'E'):
        q = m['props'].get(p)
        if q: r[p] = {a: q[a] for a in ('v', 'lo', 'hi', 'basis') if a in q}
    rows.append(r)

def dil(rs):
    n = len(rs); a = sum(max(r['c'].values()) > DILUTE for r in rs)
    return dict(n_rows=n, n_above=a, share=round(a / n, 6))
meta = dict(built=datetime.date.today().isoformat(), n=len(rows), n_by_source={s: sum(r['s'] == s for r in rows) for s in sorted({r['s'] for r in rows})},
            n_by_family={f: sum(r['fam'] == f for r in rows) for f in sorted({r['fam'] for r in rows})}, skipped=skipped,
            sources={s: {a: E['meta']['sources'][s][a] for a in ('cite', 'licence', 'url') if a in E['meta']['sources'][s]} for s in sorted({r['s'] for r in rows})},
            basis=E['meta']['basis'],
            masses=f'pymatgen {md.version("pymatgen")} atomic masses',
            composition={'mil': 'nominal wt.% read from the alloy name by build_engmat.py (Ti balance), converted to atomic fractions here',
                         'tilit': 'at.% formula of the source, served as mass fractions in engmat.json, converted back to atomic fractions here'},
            dilute=dict(threshold=DILUTE, all=dil(M['rows']), **{s: dil([r for r in M['rows'] if r['s'] == s]) for s in sorted(M['meta']['n_by_source'])},
                        note='rows of mpea.json whose largest atomic fraction exceeds the threshold; B = Borg et al. 2020, M = Machaka et al. 2021 (the rows the rule hit rates in multi.json were scored on)'),
            note='Every record is a row of engmat.json (builder scripts/build_engmat.py, verifier scripts/verify_engmat.py); nothing is added to it here except the unit conversion.')
json.dump(dict(meta=meta, rows=rows), open(DATA / 'alloyrecs.json', 'w'), separators=(',', ':'))
print('alloyrecs.json:', len(rows), 'records', meta['n_by_source'], 'skipped', skipped, '; dilute', meta['dilute'])
