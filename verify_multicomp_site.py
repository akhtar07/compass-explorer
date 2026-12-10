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
CENS = json.load(open(f'{MC}/out/ternary_census.json'))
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
    if not ok:
        chk(not os.path.exists(gp), f'{s} grid for failed system')
        chk(rec.get('cause') == CENS['per_system'].get(s), f'{s} cause')
        if d['gate'].get('error') or 'error' in d: chk(rec.get('why') == 'error', f'{s} why error'); continue
        w = rec.get('why') or {}
        badE = {e for e, v in d['gate']['edges'].items() if not (v['phase_set_match'] == 1 and v['max_dGM'] < 1)}
        chk(set(w) == badE and all(x is not None for x in w.values()), f'{s} why edges')
        for e in badE & set(w):
            v = d['gate']['edges'][e]
            chk(w[e] == v['first_mismatch'] if v['first_mismatch'] is not None else (isinstance(w[e], dict) and abs(w[e].get('dGM', -1e9) - v['max_dGM']) <= 0.05), f'{s} why {e}')
        continue
    n_ok += 1
    g = json.load(open(gp)); chk(g['sets'] == d['sets'], f'{s} sets')
    for T in map(str, d['T']):
        rl = g['rle'][T]; dec = [k for a, b in zip(rl[::2], rl[1::2]) for k in [a] * b]
        chk(dec == d['idx'][T], f'{s} {T} map')
        if 'ss1' in rec: chk(abs(rec['ss1'][T] - sum(d['sets'][k] in ('FCC', 'BCC', 'HCP') for k in d['idx'][T]) / len(d['idx'][T])) <= 5e-4, f'{s} {T} ss1')
        # the raw point order is the builder's node order
        chk(all(abs(x - i / 40) < 2e-3 and abs(y - j / 40) < 2e-3 for (x, y), (i, j) in zip(d['grid'], NODES)), f'{s} grid order')
    chk(sorted(q['id'] for q in g['mp']) == ho.get(s, []), f'{s} mp ids')
    for q in g['mp']:
        c = parse(q['f']); t = sum(c.values())
        chk(all(abs(q['c'][k] - c.get(e, 0) / t) < 1e-4 for k, e in enumerate(E)), f'{s} {q["id"]} composition')
chk(I['meta']['n_ok'] == n_ok and I['meta']['n'] == len(raw), 'ternary meta counts')
grids = {os.path.basename(p)[:-5] for p in glob.glob(f'{PUB}/terngrid/*.json')}
chk(len(grids) == n_ok, f'terngrid files {len(grids)} vs {n_ok}')

V0 = json.load(open(f'{PUB}/data/mcvalid.json'))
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
    # single-solid-solution window, re-derived by a plain scan: longest run of one identical FCC/BCC/HCP set, earliest on ties
    st = ['+'.join(sorted(p if v[1] == 1 else f'{p}*{v[1]}' for p, v in r['ph'].items())) for r in d['res']]
    best = None; run0 = None
    for i in range(len(st) + 1):
        if i < len(st) and st[i] in ('FCC', 'BCC', 'HCP') and run0 is not None and st[i] == st[run0]: continue
        if run0 is not None and (best is None or i - run0 > best[1] - best[0] + 1): best = (run0, i - 1)
        run0 = i if i < len(st) and st[i] in ('FCC', 'BCC', 'HCP') else None
    exp = [d['res'][best[0]]['T'], d['res'][best[1]]['T'], st[best[0]]] if best else None
    chk(rec.get('ss') == exp, f'{s} ss window')
    nss = sum(x in ('FCC', 'BCC', 'HCP') for x in st)
    chk(bool(rec.get('ss_split')) == bool(best and nss != best[1] - best[0] + 1), f'{s} ss split')
chk(M['meta']['n_ok'] == mok, 'multi n_ok')
# population shares, from the site's own run-length scans (not the raw files the summary script read)
def pcls(st):
    if not st: return 'no result'
    ph = [x.split('*')[0] for x in st.split('+')]
    if 'LIQUID' in ph: return 'liquid'
    if any(x not in ('FCC', 'BCC', 'HCP') for x in ph): return 'compound'
    return 'single SS' if st in ('FCC', 'BCC', 'HCP') else 'multi SS'
pop = {'900K': collections.defaultdict(collections.Counter), 'T_s': collections.defaultdict(collections.Counter)}
for s_, r in M['sys'].items():
    if not r['ok']: continue
    st = [M['sets'][a] for a, n in zip(r['k'][::2], r['k'][1::2]) for _ in range(n)]; n = str(len(s_.split('-')))
    pop['900K'][n][pcls(st[M['meta']['T'].index(900.0)])] += 1
    fl = next((i for i, x in enumerate(st) if 'LIQUID' in [y.split('*')[0] for y in x.split('+')]), None)
    below = [x for x in (st[:fl] if fl is not None else st) if x]
    pop['T_s'][n][pcls(below[-1]) if (fl != 0 and below) else 'liquid'] += 1
for k, by in pop.items():
    for n, c in by.items():
        t = sum(c.values()); chk({q: round(v / t, 3) for q, v in c.items()} == V0['population']['shares'][k][n], f'population {k} {n}')

# ---------------- validation / liquidus
V = json.load(open(f'{PUB}/data/mcvalid.json'))
VS = json.load(open(f'{MC}/out/validation.json')); AS = json.load(open(f'{MC}/out/analysis.json')); LS = json.load(open(f'{MC}/out/liquidus_score.json'))
chk(V['preregistered']['all'] == VS['primary_th0.02']['all'], 'prereg numbers')
chk(all(V['posthoc'][k] == AS[k] for k in ('all', 'by_tier', 'simple_edges', 'with_intermetallic_edges', 'relaxed_B2_as_BCC_gaps_merged')), 'posthoc numbers')
chk(V['preregistered']['baselines'] == VS['primary_th0.02']['baselines'], 'prereg baselines')
for t in 'ABC':
    c = collections.Counter(r['meas'] for r in VS['rows_primary'] if tier(sorted(r['comp'])) == t); top = sorted(c.items(), key=lambda x: (-x[1], x[0]))[0]
    chk(V['posthoc']['tier_majority'][t] == [top[0], round(top[1] / sum(c.values()), 4)], f'tier majority {t}')
chk(V['liquidus']['primary'] == json.loads(json.dumps(LS['primary'])), 'liquidus numbers')
chk(len(V['liquidus_rows']) == len(LS['rows']), 'liquidus rows')
for a, b in zip(V['liquidus_rows'], LS['rows']):
    chk(a['sys'] == b['sys'] and a['calc'] == b['calc'] and abs(a['meas'] - b['meas']) <= 0.05 and a['flag'] == b['flag'], f'liquidus row {a["sys"]}')
chk(len(V['rows']) == len(VS['rows_primary']), 'validation rows')
for a, b in zip(V['rows'], VS['rows_primary']): chk(a['tier'] == tier(sorted(b['comp'])) and a['pred'] == b['pred'] and a['meas'] == b['meas'], f'validation row {b["system"]}')
fim = [r for r in VS['rows_primary'] if r['pred'] == 'IM' and r['meas'] != 'IM']
chk(dict(V['posthoc']['false_IM']['by_measured']) == dict(collections.Counter(r['meas'] for r in fim)) and V['posthoc']['false_IM']['n'] == len(fim), 'false IM by measured')
# B2 count needs the phase sets, which the rows do not carry: check against its source and bounds
F = V['posthoc']['false_IM']; bp = dict(F['by_phase'])
chk(F == AS['false_IM'] and max(bp.get('B2_BCC#ORD', 0), bp.get('BCC_4SL#ORD', 0)) <= F['n_with_B2_order'] <= min(F['n'], bp.get('B2_BCC#ORD', 0) + bp.get('BCC_4SL#ORD', 0)), 'false IM B2')
mim = [r for r in VS['rows_primary'] if r['meas'] == 'IM' and r['pred'] != 'IM']
chk(dict(V['posthoc']['missed_IM']['predicted_as']) == dict(collections.Counter(r['pred'] for r in mim)), 'missed IM predicted_as')
# liquidus outliers, from the score rows
pr = [r for r in LS['rows'] if r['unary'] == 'global' and r['n'] >= 3]; hi = [r for r in pr if r['calc'] - r['meas'] > 300]
o = V['liquidus']['outliers_high']; has = lambda r, es: any(e in r['sys'].split('-') for e in es)
chk(o['n'] == len(hi) and o['n_with_Cu'] == sum(has(r, ['Cu']) for r in hi) and o['n_with_Nb_Si_Hf'] == sum(has(r, ['Nb', 'Si', 'Hf']) for r in hi), 'liquidus outliers')
chk(abs(o['share_Cu_all'] - sum(has(r, ['Cu']) for r in pr) / len(pr)) < 6e-4, 'liquidus Cu share')
# failure census: recount from the raw gate records
cen = V['census']; nf = sum(1 for p in raw.values() if not (lambda d: bool(d['gate'].get('pass')) and 'error' not in d)(json.load(open(p))))
chk(cen['n'] == len(raw) and cen['n'] - cen['n_pass'] == nf and sum(cen['causes'].values()) == nf, 'census totals')
chk(sum(cen['other_split'].values()) == cen['causes']['other'], 'census other split')
# run checksums, by the shell
import subprocess
for k in ('ternary_fb', 'multi_fb'):
    sh = subprocess.run(f'LC_ALL=C sh -c "cat {MC}/out/final/{k}/*.json | md5sum"', shell=True, capture_output=True, text=True).stdout.split()[0]
    chk(V['runs'][k]['md5'] == sh, f'{k} checksum')

json.dump(dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), ternaries=len(raw), ternaries_ok=n_ok, multi=len(rawm), multi_ok=mok,
               date=datetime.date.today().isoformat()), open(f'{PUB}/data/multicomp_verify.json', 'w'), indent=1)
print(f'ternaries {len(raw)} ({n_ok} with sections); 4-6 element {len(rawm)} ({mok} with scans)')
if bad: print('FAIL', len(bad), bad[:20]); sys.exit(1)
print('PASS: zero mismatches')
