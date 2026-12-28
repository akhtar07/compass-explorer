#!/usr/bin/env python3
"""verify_alloyrecs.py -- independent check of public/data/alloyrecs.json.

Does not start from engmat.json's mass fractions (the builder's input) for the compositions:
  * the 286 literature records are re-read from the source file raw/design/zenodo_ti/dax-ti-static.csv, whose formula
    column is already in atomic fractions: the served atomic fractions must equal the source formula (2e-4; the
    builder's route went at.% -> mass fraction (6 dp) -> at.% with a different mass table);
  * the 26 MIL-HDBK-5J records: nominal wt.% parsed again from the alloy name by a separate parser and converted
    with the atomic weights served in elements.json (MAGPIE), not pymatgen (tolerance 2e-4).
Properties, conditions, phases and DOI must equal the engmat.json record of the same id; every alloy record of
engmat.json with a composition must be present once; fractions sum to 1; the dilute-alloy shares are recounted from mpea.json.
--mutate: each listed perturbation (in memory) must be caught.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python verify_alloyrecs.py [--mutate]
"""
import json, csv, re, sys, copy, datetime
from pathlib import Path
HERE = Path(__file__).resolve().parent; DATA = HERE / 'public/data'


def check(D, E, EL, M, SRC):
    bad = []; eng = {m['id']: m for m in E['materials']}
    AW = lambda e: float(EL[e]['MAGPIE_AtomicWeight'])
    want = [m['id'] for m in E['materials'] if m.get('comp') and m['family'] != 'element']
    ids = [r.get('id') for r in D['rows']]
    if sorted(ids) != sorted(want): bad.append(f'record set differs: {len(ids)} served, {len(want)} alloy records with a composition in engmat.json')
    if D['meta']['n'] != len(D['rows']): bad.append('meta.n')
    for r in D['rows']:
        m = eng.get(r.get('id')); tag = r.get('id')
        if m is None: bad.append(f'{tag}: not in engmat.json'); continue
        c = r['c']
        if abs(sum(c.values()) - 1) > 5e-6 or any(not (0 < x <= 1) for x in c.values()): bad.append(f'{tag}: atomic fractions do not sum to 1')
        if r['k'] != '-'.join(sorted(c)): bad.append(f'{tag}: system key')
        if r['name'] != m['name'] or r['s'] != m['src'] or r['fam'] != m['family'] or r.get('cond') != m.get('cond') or r.get('ph') != m.get('phases') or r.get('doi') != m.get('doi'): bad.append(f'{tag}: name / source / condition / phases / doi')
        if r['w'] != {e: m['comp'][e] for e in r['w']} or set(r['w']) != {e for e, x in m['comp'].items() if x > 0}: bad.append(f'{tag}: mass fractions differ from engmat.json')
        for p in ('sy', 'uts', 'E'):
            q = m['props'].get(p); exp = None if not q else {a: q[a] for a in ('v', 'lo', 'hi', 'basis') if a in q}
            if r.get(p) != exp: bad.append(f'{tag}: {p}')
        if m['src'] == 'tilit':
            src = SRC.get(tag.split(':')[1])
            if src is None: bad.append(f'{tag}: not in the source file'); continue
            parts = re.findall(r'([A-Z][a-z]?)\s*([0-9.]+)', src['formula']); at = {}
            for e, x in parts: at[e] = at.get(e, 0.0) + float(x)
            tot = sum(at.values()); at = {e: x / tot for e, x in at.items() if x > 0}
            if set(at) != set(c) or any(abs(at[e] - c[e]) > 2e-4 for e in at): bad.append(f'{tag}: atomic fractions {c} != source formula {src["formula"]}')
            if r.get('doi') != src['R2']: bad.append(f'{tag}: doi')
        else:
            nm = re.search(r'Ti(-[0-9A-Za-z.\-]+)', r['name']); w = {}
            if nm:
                for part in nm.group(1).split('-'):
                    g = re.fullmatch(r'([0-9]+(?:\.[0-9]+)?)([A-Z][a-z]?)', part)
                    if g: w[g.group(2)] = w.get(g.group(2), 0.0) + float(g.group(1))
            w['Ti'] = 100 - sum(w.values())
            mol = {e: x / AW(e) for e, x in w.items() if x > 0}; tot = sum(mol.values())
            if set(mol) != set(c) or any(abs(mol[e] / tot - c[e]) > 2e-4 for e in mol): bad.append(f'{tag}: atomic fractions {c} != name {r["name"]}')
    dl = D['meta']['dilute']; thr = dl['threshold']
    for key, rs in [('all', M['rows'])] + [(s, [x for x in M['rows'] if x['s'] == s]) for s in M['meta']['n_by_source']]:
        top = [max(x['c'].values()) for x in rs]; a = len([t for t in top if t > thr])
        g = dl.get(key, {})
        if g.get('n_rows') != len(rs) or g.get('n_above') != a or abs(g.get('share', -1) - a / len(rs)) > 5.1e-7: bad.append(f'dilute share {key}: {g} vs {a} of {len(rs)}')
    for s in {r['s'] for r in D['rows']}:
        if D['meta']['sources'].get(s, {}).get('licence') != E['meta']['sources'][s].get('licence'): bad.append(f'licence of {s}')
    return bad


if __name__ == '__main__':
    D = json.load(open(DATA / 'alloyrecs.json')); E = json.load(open(DATA / 'engmat.json')); EL = json.load(open(DATA / 'elements.json')); M = json.load(open(DATA / 'mpea.json'))
    with open(HERE / 'raw/design/zenodo_ti/dax-ti-static.csv', newline='', encoding='utf8') as fh: SRC = {r['id']: r for r in csv.DictReader(fh)}
    bad = check(D, E, EL, M, SRC)
    print(f'alloyrecs.json: {len(D["rows"])} records; {sum(r["s"] == "tilit" for r in D["rows"])} compositions re-read from the Zenodo source formula, {sum(r["s"] != "tilit" for r in D["rows"])} from the alloy name')
    if '--mutate' in sys.argv:
        def mut(name, f):
            X = copy.deepcopy(D); f(X); n = len(check(X, E, EL, M, SRC)); print(f'  mutation {name}: {"caught" if n else "NOT CAUGHT"} ({n})'); return n > 0
        lit = next(i for i, r in enumerate(D['rows']) if r['s'] == 'tilit'); mil = next(i for i, r in enumerate(D['rows']) if r['s'] == 'mil' and len(r['c']) > 2)
        def at_lit(X): c = X['rows'][lit]['c']; a, b = list(c)[:2]; c[a] -= 0.001; c[b] += 0.001
        def at_mil(X): c = X['rows'][mil]['c']; a, b = list(c)[:2]; c[a] -= 0.001; c[b] += 0.001
        def wt_as_at(X): X['rows'][mil]['c'] = dict(X['rows'][mil]['w'])           # mass fractions passed off as atomic fractions
        def sy(X): r = next(r for r in X['rows'] if 'sy' in r); k = 'v' if 'v' in r['sy'] else 'lo'; r['sy'][k] += 10
        def drop(X): X['rows'].pop(5); X['meta']['n'] -= 1
        def dup(X): X['rows'].append(copy.deepcopy(X['rows'][0])); X['meta']['n'] += 1
        def doi(X): X['rows'][lit]['doi'] = '10.1000/x'
        def share(X): X['meta']['dilute']['all']['share'] = 0.024
        def thr(X): X['meta']['dilute']['threshold'] = 0.45
        res = [mut(f.__name__, f) for f in (at_lit, at_mil, wt_as_at, sy, drop, dup, doi, share, thr)]
        if bad or not all(res): print('FAIL: mutation test'); sys.exit(1)
        print(f'PASS: {len(res)} of {len(res)} mutations caught; unmutated file has zero mismatches'); sys.exit(0)
    json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), records=len(D['rows']), date=datetime.date.today().isoformat()), open(DATA / 'alloyrecs_verify.json', 'w'), indent=1)
    if bad: print('FAIL', len(bad)); [print('  ', b) for b in bad[:30]]; sys.exit(1)
    print('PASS: zero mismatches')
