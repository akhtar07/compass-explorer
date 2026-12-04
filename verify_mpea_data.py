#!/usr/bin/env python3
"""verify_mpea_data.py -- re-reads both raw csv files with the standard csv module (no pandas) and compares every
field of every row of mpea.json, in order. Exit 1 on any mismatch."""
import csv, json, re, sys, hashlib, datetime
from pathlib import Path
HERE = Path(__file__).resolve().parent
J = json.load(open(HERE / 'public/data/mpea.json'))
bad = []
for s, m in J['meta']['sources'].items():
    if hashlib.sha256((HERE.parent / m['file']).read_bytes()).hexdigest() != m['sha256']: bad.append(f'sha {s}')

def f(v):
    v = (v or '').strip()
    if not v or v.lower() == 'nan': return None
    try: return float(v)
    except ValueError: return None
def t(v):
    v = (v or '').strip(); return v or None
def comp(c):
    tot = sum(c.values()); return {k: round(v / tot, 6) for k, v in sorted(c.items()) if v > 0}

want = []
with open(HERE.parent / J['meta']['sources']['B']['file'], newline='', encoding='utf-8') as fh:
    for r in csv.DictReader(fh):
        c = {}
        for el, n in re.findall(r'([A-Z][a-z]?)([0-9.]+)', r['FORMULA']): c[el] = c.get(el, 0) + float(n)
        want.append(dict(s='B', f=r['FORMULA'], c=comp(c), ph=t(r['PROPERTY: Microstructure']), cls=t(r['PROPERTY: BCC/FCC/other']),
                         proc=t(r['PROPERTY: Processing method']), test=t(r['PROPERTY: Type of test']),
                         T=f(r['PROPERTY: Test temperature ($^\\circ$C)']), HV=f(r['PROPERTY: HV']), YS=f(r['PROPERTY: YS (MPa)']),
                         UTS=f(r['PROPERTY: UTS (MPa)']), el=f(r['PROPERTY: Elongation (%)']), E=f(r['PROPERTY: Exp. Young modulus (GPa)']),
                         rho=f(r['PROPERTY: Exp. Density (g/cm$^3$)']), doi=t(r['REFERENCE: doi']), yr=f(r['REFERENCE: year'])))
with open(HERE.parent / J['meta']['sources']['M']['file'], newline='', encoding='latin-1') as fh:
    rd = csv.reader(fh); hdr = next(rd); ix = {h: i for i, h in enumerate(hdr)}
    els = hdr[2:27]
    for r in rd:
        if not any(x.strip() for x in r): continue
        c = {e: float(r[ix[e]]) for e in els if f(r[ix[e]])}
        if not c: continue
        want.append(dict(s='M', f=t(r[ix['Alloy ']]), c=comp(c), ph=t(r[ix['Phases']]), micro=t(r[ix['Microstructure']]),
                         route=t(r[ix['Sythesis_Route']]), hom=f(r[ix['Homogenization_Temp']]), ann=f(r[ix['Annealing_Temp']]),
                         anntime=f(r[ix['Annealing_Time_(min)']]), hcw=t(r[ix['Hot-Cold_Working']]), doi=t(r[ix['References']])))
for w in want:
    w['k'] = '-'.join(w['c'])
    for k in [k for k, v in w.items() if v is None]: del w[k]
got = J['rows']
if len(got) != len(want): bad.append(f'rows {len(got)} vs {len(want)}')
for i, (g, w) in enumerate(zip(got, want)):
    if set(g) != set(w): bad.append(f'row {i} keys {set(g) ^ set(w)}'); continue
    for k in w:
        if k == 'c':
            if g[k].keys() != w[k].keys() or any(abs(g[k][e] - w[k][e]) > 1e-6 for e in w[k]): bad.append(f'row {i} c')
        elif g[k] != w[k]: bad.append(f'row {i} {k}: {g[k]!r} vs {w[k]!r}')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=sum(len(r) for r in got),
               date=datetime.date.today().isoformat()), open(HERE / 'public/data/mpea_verify.json', 'w'), indent=1)
print(f'mpea.json: {len(got)} rows re-read from the raw csv files')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
