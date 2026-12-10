#!/usr/bin/env python3
"""verify_multicomp_site.py -- independent check of build_multicomp_site.py output against the raw multicomp results.
Re-derives, without the builder's code: per-ternary gate status, tier, MP compound list and compositions, and every
decoded section map (all systems, all temperatures) from out/ternary_fb; every 4-6 element record (gate, tier, phase
set per T and fractions) from out/multi(+_fb); the validation and liquidus numbers from their source JSON.
Writes public/data/multicomp_verify.json."""
import json, glob, os, re, sys, itertools, collections, datetime
import pandas as pd
H = '/data/faiz_prutha_vasant/new_clean'; MC = f'{H}/multicomp'; PUB = f'{H}/compass-app/public'
bad = []
def chk(cond, msg):
    if not cond: bad.append(msg)

lab = pd.read_csv(f'{H}/data/processed/labels/phase_labels_970_v2.1.csv').set_index('pair')['y_intermetallic'].astype(int).to_dict()
mp = pd.DataFrame(json.load(open(f'{PUB}/data/mpcomp.json'))['rows'], columns=['id', 'f', 'cs', 'Ef', 'Eh', 'sg', 'th', 'st'])
mp = mp[mp.st & (mp.cs.str.count('-') >= 2)]
ho = mp.groupby('cs')['id'].apply(sorted).to_dict()


def tier(E):
    subs = ['-'.join(t) for n in range(3, len(E) + 1) for t in itertools.combinations(sorted(E), n)]
    if any(s in ho for s in subs): return 'C'
    return 'B' if any(lab['-'.join(q)] for q in itertools.combinations(sorted(E), 2)) else 'A'


def parse(f):
    c = collections.Counter()
    for el, n in re.findall(r'([A-Z][a-z]?)(\d*\.?\d*)', f): c[el] += float(n or 1)
    return c

# ---------------- ternaries
I = json.load(open(f'{PUB}/data/ternindex.json'))
raw = {json.load(open(p))['system']: p for p in glob.glob(f'{MC}/out/final/ternary_fb/*.json')}
chk(set(I['sys']) == set(raw), f'ternary system sets differ ({len(set(I["sys"]) ^ set(raw))})')
NODES = [(i, j) for i in range(41) for j in range(41) if i + j <= 40]
n_ok = 0
for s, p in sorted(raw.items()):
    d = json.load(open(p)); rec = I['sys'].get(s, {}); E = s.split('-')
    ok = bool(d['gate'].get('pass')) and 'error' not in d and bool(d.get('sets'))
    chk(rec.get('ok') == ok, f'{s} ok'); chk(rec.get('tier') == tier(E), f'{s} tier')
    chk(rec.get('mp') == len(ho.get(s, [])), f'{s} mp count')
    chk(rec.get('ov') == (d['gate'].get('unary_override') or None), f'{s} override')
    gp = f'{PUB}/terngrid/{s}.json'
    if not ok: chk(not os.path.exists(gp), f'{s} grid for failed system'); continue
    n_ok += 1
    g = json.load(open(gp)); chk(g['sets'] == d['sets'], f'{s} sets')
    for T in map(str, d['T']):
        rl = g['rle'][T]; dec = [k for a, b in zip(rl[::2], rl[1::2]) for k in [a] * b]
        chk(dec == d['idx'][T], f'{s} {T} map')
        # the raw point order is the builder's node order
        chk(all(abs(x - i / 40) < 2e-3 and abs(y - j / 40) < 2e-3 for (x, y), (i, j) in zip(d['grid'], NODES)), f'{s} grid order')
    chk(sorted(q['id'] for q in g['mp']) == ho.get(s, []), f'{s} mp ids')
    for q in g['mp']:
        c = parse(q['f']); t = sum(c.values())
        chk(all(abs(q['c'][k] - c.get(e, 0) / t) < 1e-4 for k, e in enumerate(E)), f'{s} {q["id"]} composition')
chk(I['meta']['n_ok'] == n_ok and I['meta']['n'] == len(raw), 'ternary meta counts')
grids = {os.path.basename(p)[:-5] for p in glob.glob(f'{PUB}/terngrid/*.json')}
chk(len(grids) == n_ok, f'terngrid files {len(grids)} vs {n_ok}')

# ---------------- 4-6 elements
M = json.load(open(f'{PUB}/data/multieq.json'))
rawm = {os.path.basename(p): p for p in glob.glob(f'{MC}/out/final/multi_fb/*.json')}
chk(len(M['sys']) == len(rawm), 'multi count')
mok = 0
for b, p in sorted(rawm.items()):
    d = json.load(open(p)); s = d['system']; rec = M['sys'].get(s); E = s.split('-')
    if rec is None: bad.append(f'{s} missing'); continue
    ok = bool(d['gate'].get('pass')) and 'error' not in d and bool(d.get('res'))
    chk(rec['ok'] == ok and rec['tier'] == tier(E), f'{s} ok/tier')
    if not ok: chk(not os.path.exists(f'{PUB}/multigrid/{s}.json'), f'{s} grid for failed'); continue
    mok += 1
    G = json.load(open(f'{PUB}/multigrid/{s}.json'))
    dec = [k for a, n in zip(rec['k'][::2], rec['k'][1::2]) for k in [a] * n]
    chk(dec == G['k'], f'{s} index vs grid')
    for i, r in enumerate(d['res']):
        names = sorted((p if v[1] == 1 else f'{p}*{v[1]}', v[0]) for p, v in r['ph'].items())
        chk(M['sets'][G['k'][i]] == '+'.join(n for n, _ in names), f'{s} T{r["T"]} set')
        chk(G['f'][i] == [round(100 * f) for _, f in names], f'{s} T{r["T"]} fractions')
    chk([r['T'] for r in d['res']] == M['meta']['T'], f'{s} T grid')
chk(M['meta']['n_ok'] == mok, 'multi n_ok')

# ---------------- validation / liquidus
V = json.load(open(f'{PUB}/data/mcvalid.json'))
VS = json.load(open(f'{MC}/out/validation.json')); AS = json.load(open(f'{MC}/out/analysis.json')); LS = json.load(open(f'{MC}/out/liquidus_score.json'))
chk(V['preregistered']['all'] == VS['primary_th0.02']['all'], 'prereg numbers')
chk(V['posthoc']['all'] == AS['all'] and V['posthoc']['by_tier'] == AS['by_tier'], 'posthoc numbers')
chk(V['liquidus']['primary'] == json.loads(json.dumps(LS['primary'])), 'liquidus numbers')
chk(len(V['liquidus_rows']) == len(LS['rows']), 'liquidus rows')
for a, b in zip(V['liquidus_rows'], LS['rows']):
    chk(a['sys'] == b['sys'] and a['calc'] == b['calc'] and abs(a['meas'] - b['meas']) <= 0.05 and a['flag'] == b['flag'], f'liquidus row {a["sys"]}')
chk(len(V['rows']) == len(VS['rows_primary']), 'validation rows')

json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), ternaries=len(raw), ternaries_ok=n_ok, multi=len(rawm), multi_ok=mok,
               date=datetime.date.today().isoformat()), open(f'{PUB}/data/multicomp_verify.json', 'w'), indent=1)
print(f'ternaries {len(raw)} ({n_ok} with sections); 4-6 element {len(rawm)} ({mok} with scans)')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
