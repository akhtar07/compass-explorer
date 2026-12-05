#!/usr/bin/env python3
"""verify_bmg_data.py -- re-reads the Afflerbach xlsx with openpyxl (no pandas) and the two Morgan/Schultz csv files with the csv module,
re-derives the full_data.csv column assignment (all six orders) from the raw files, parses every formula with its own tokenizer, and compares every field of every row of bmg.json in order. Exit 1 on any mismatch."""
import csv, json, sys, hashlib, datetime
from pathlib import Path
from openpyxl import load_workbook
HERE = Path(__file__).resolve().parent
J = json.load(open(HERE / 'public/data/bmg.json'))
bad = []
for s, m in J['meta']['sources'].items():
    if hashlib.sha256((HERE.parent / m['file']).read_bytes()).hexdigest() != m['sha256']: bad.append(f'sha {s}')

def parse(f):   # character scanner, independent of the builder's regex
    f = str(f).replace(' ', ''); c = {}; i = 0
    while i < len(f):
        if not f[i].isupper(): raise ValueError(f)
        e = f[i]; i += 1
        if i < len(f) and f[i].islower(): e += f[i]; i += 1
        j = i
        while j < len(f) and (f[j].isdigit() or f[j] == '.'): j += 1
        c[e] = c.get(e, 0) + (float(f[i:j]) if j > i else 1.0); i = j
    t = sum(c.values()); return {k: round(v / t, 6) for k, v in sorted(c.items()) if v > 0}
def fl(v):
    if v is None or v == '': return None
    try:
        x = float(v); return None if x != x else x
    except (TypeError, ValueError): return None

want = []
ws = load_workbook(HERE.parent / J['meta']['sources']['A']['file'], read_only=True, data_only=True)[J['meta']['sources']['A']['sheet']]
it = ws.iter_rows(values_only=True); hdr = list(next(it)); ix = {h: i for i, h in enumerate(hdr)}
for r in it:
    if r[ix['formula']] is None: continue
    d = r[ix['REFERENCE: doi']]
    want.append(dict(s='A', f=str(r[ix['formula']]).strip(), c=parse(r[ix['formula']]), Tg=fl(r[ix['Tg (K)']]), Tx=fl(r[ix['Tx (K)']]),
                     Tl=fl(r[ix['Tl (K)']]), Dmax=fl(r[ix['Dmax (mm)']]), Rc=fl(r[ix['Rc (K/s)']]), doi=str(d).strip() if d else None))
TS = J['meta']['sources']['S']['temps']
if hashlib.sha256((HERE.parent / TS['file']).read_bytes()).hexdigest() != TS['sha256']: bad.append('sha full_data')
with open(HERE.parent / J['meta']['sources']['S']['file'], newline='') as fh: GS = list(csv.DictReader(fh))
with open(HERE.parent / TS['file'], newline='') as fh: FD = list(csv.DictReader(fh))
if len(GS) != len(FD) or any(g['composition'] != f['composition'] or float(g['dmax']) != float(f['dmax']) for g, f in zip(GS, FD)): bad.append('full_data rows do not align with GB_2_data')
# re-derive the header assignment from the raw files: all six orders, ordering and agreement with the raw xlsx rows
import itertools
akey = lambda c: tuple((e, round(v, 4)) for e, v in c.items())
AT = {}
for w in want:
    if all(w[k] is not None for k in ('Tg', 'Tx', 'Tl')): AT.setdefault(akey(w['c']), []).append((w['Tg'], w['Tx'], w['Tl']))
score = {}
for p in itertools.permutations(('tx', 'tg', 'tl')):
    o = m = n = 0
    for f in FD:
        t = [float(f[h]) for h in p]; o += t[0] < t[1] < t[2]
        k = akey(parse(f['composition']))
        if k in AT: n += 1; m += any(all(abs(u - v) <= 1 for u, v in zip(t, a)) for a in AT[k])
    score[','.join(p)] = dict(ordered=o, match_1K=m, n_shared=n)
win = [p for p in score if score[p]['match_1K'] > 0]
if len(win) != 1 or win[0] != ','.join(TS['colmap'][k] for k in ('Tg', 'Tx', 'Tl')): bad.append(f'column assignment not unique or differs: {score}')
if score != TS['permutations']: bad.append('permutation scores differ from meta')
if J['meta']['temps_both'] != dict(n=score[win[0]]['n_shared'], n_match_1K=score[win[0]]['match_1K']) if win else True: bad.append('meta temps_both')
hg, hx, hl = win[0].split(',') if win else ('tx', 'tg', 'tl')
for r, f in zip(GS, FD):
    want.append(dict(s='S', f=r['composition'].strip(), c=parse(r['composition']), Tg=fl(f[hg]), Tx=fl(f[hx]), Tl=fl(f[hl]), Dmax=fl(r['dmax'])))
for w in want:
    w['k'] = '-'.join(w['c'])
    T = [w.get(k) for k in ('Tg', 'Tx', 'Tl')]; fl_ = []
    pairs = [(0, 1, 'Tg>=Tx'), (1, 2, 'Tx>=Tl'), (0, 2, 'Tg>=Tl')]
    for a, b, lab in pairs:
        if T[a] is not None and T[b] is not None and T[a] >= T[b]: fl_.append(lab)
    if any(t is not None and t <= 300 for t in T): fl_.append('T<=300K')
    w['flag'] = fl_ or None
    for k in [k for k, v in w.items() if v is None]: del w[k]
got = J['rows']
if len(got) != len(want): bad.append(f'rows {len(got)} vs {len(want)}')
for i, (g, w) in enumerate(zip(got, want)):
    if set(g) != set(w): bad.append(f'row {i} keys {set(g) ^ set(w)}'); continue
    for k in w:
        if k == 'c':
            if g[k].keys() != w[k].keys() or any(abs(g[k][e] - w[k][e]) > 1e-6 for e in w[k]): bad.append(f'row {i} c')
        elif isinstance(w[k], float):
            if abs(g[k] - w[k]) > 1e-9 * max(1, abs(w[k])): bad.append(f'row {i} {k}: {g[k]!r} vs {w[k]!r}')
        elif g[k] != w[k]: bad.append(f'row {i} {k}: {g[k]!r} vs {w[k]!r}')
M = J['meta']
if M['n_rows'] != len(want) or M['n_by_source'] != {s: sum(w['s'] == s for w in want) for s in 'AS'}: bad.append('meta counts')
if M['n_filled'] != {k: sum(k in w for w in want) for k in ('Tg', 'Tx', 'Tl', 'Dmax', 'Rc')}: bad.append('meta n_filled')
json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=sum(len(r) for r in got),
               date=datetime.date.today().isoformat()), open(HERE / 'public/data/bmg_verify.json', 'w'), indent=1)
print(f'bmg.json: {len(got)} rows re-read from the raw xlsx (openpyxl) and csv')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
