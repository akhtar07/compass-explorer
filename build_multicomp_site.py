#!/usr/bin/env python3
"""build_multicomp_site.py -- site data for the binary-extrapolated multicomponent phase diagrams (multicomp/).
Inputs (all produced by multicomp/*.py; see multicomp/LEDGER.md):
  multicomp/out/final/ternary_fb/<A-B-C>.json   isothermal sections, 6934 ternaries (Rudra 160800; gate + fallback)
  multicomp/out/final/multi_fb/<...>.json       equiatomic T scans, 14196 4-6 element systems (Rudra 160801)
  multicomp/out/validation.json, analysis.json, ternary_census.json
  public/data/mpcomp.json (MP stable compounds), public/data/mpea.json (measured alloys), pairs.json labels
Outputs:
  public/terngrid/<A-B-C>.json   {s, T, sets, rle: {T: [set, run, set, run, ...]} over the 0.025 grid (xB outer,
                                  xC inner, xB + xC <= 1), frac: {T: [[%...] per run]}? no: fractions dropped}
  public/data/ternindex.json      one record per ternary (gate, cause, override, tier, MP higher-order compounds,
                                  measured alloys, single-phase area per T)
  public/data/multieq.json        sets dictionary + per 4-6 element system: gate, tier, run-length set index per T
  public/multigrid/<sys>.json     per passing 4-6 element system: set index and phase fractions (%) per T
  public/data/mcvalid.json        validation summary (pre-registered + post hoc with CIs) and per-unit rows
Fractions in the sections are not shipped (size); the per-point phase set is exact."""
import json, glob, os, re, sys, itertools, collections, csv, hashlib, datetime
H = '/data/faiz_prutha_vasant/new_clean'; MC = f'{H}/multicomp'; PUB = f'{H}/compass-app/public'
TERN = os.environ.get('TERN', f'{MC}/out/final/ternary_fb')     # final deterministic run (Rudra 160800)
SOL = {'FCC', 'BCC', 'HCP'}


def sha(p): return hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16]


lab = {r['pair']: int(r['y_intermetallic']) for r in csv.DictReader(open(f'{H}/data/processed/labels/phase_labels_970_v2.1.csv'))}
MPC = json.load(open(f'{PUB}/data/mpcomp.json'))['rows']
MP_HO = collections.defaultdict(list)
for r in MPC:
    if r[7] and len(r[2].split('-')) >= 3: MP_HO[r[2]].append(r)


def mp_higher(E):
    E = sorted(E); out = []
    for n in range(3, len(E) + 1):
        for t in itertools.combinations(E, n): out += MP_HO.get('-'.join(t), [])
    return out


def simple(E): return not any(lab['-'.join(q)] for q in itertools.combinations(sorted(E), 2))
def tier(E): return 'C' if mp_higher(E) else ('A' if simple(E) else 'B')


def formula_comp(f):
    c = collections.Counter()
    for el, n in re.findall(r'([A-Z][a-z]?)(\d*\.?\d*)', f): c[el] += float(n) if n else 1.0
    t = sum(c.values()); return {e: v / t for e, v in c.items()}


MEAS = json.load(open(f'{PUB}/data/mpea.json'))['rows']
src = open(f'{H}/compass-app/build_alloyspace.py').read()
ns = {}; exec(src[src.index('ORDERED = '):src.index('ckey = ')], ns); pgroup = ns['pgroup']

# ---------------------------------------------------------------- ternaries
import shutil
for d in ('terngrid', 'multigrid'): shutil.rmtree(f'{PUB}/{d}', ignore_errors=True)   # no stale files from earlier builds
os.makedirs(f'{PUB}/terngrid', exist_ok=True)
N = 40; GRID = [(i, j) for i in range(N + 1) for j in range(N + 1) if i + j <= N]
tidx = {}; nfiles = 0
CEN0 = json.load(open(f'{MC}/out/ternary_census.json')); assert CEN0['source'].endswith('final/ternary_fb'), 'stale census'
meas3 = collections.defaultdict(list)
for r in MEAS:
    if len(r['c']) == 3: meas3['-'.join(sorted(r['c']))].append(dict(c=[round(r['c'][e], 4) for e in sorted(r['c'])], g=pgroup(r), s=r['s'], doi=r.get('doi')))
for f in sorted(glob.glob(f'{TERN}/*.json')):
    d = json.load(open(f)); s = d['system']; E = s.split('-'); g = d['gate']
    ok = bool(g.get('pass')) and 'error' not in d and d.get('sets')
    mp = [dict(id=r[0], f=r[1], c=[round(formula_comp(r[1]).get(e, 0), 4) for e in E], icsd=not r[6]) for r in MP_HO.get(s, [])]
    rec = dict(ok=bool(ok), tier=tier(E), simple=simple(E), mp=len(mp), meas=len(meas3.get(s, [])))
    if g.get('unary_override'): rec['ov'] = g['unary_override']
    if not ok:
        rec['cause'] = CEN0['per_system'][s]                     # failure census class (mc_ternary_census.py)
        rec['why'] = ('error' if (g.get('error') or 'error' in d) else
                      {e: (v['first_mismatch'] if v['first_mismatch'] is not None else dict(dGM=round(v['max_dGM'], 1)))
                       for e, v in g.get('edges', {}).items() if v['phase_set_match'] < 1 or v['max_dGM'] >= 1})
    if ok:
        assert len(d['grid']) == len(GRID), s
        for (b, c), (i, j) in zip(d['grid'], GRID): assert abs(b - i / N) < 2e-3 and abs(c - j / N) < 2e-3, s
        rle = {}; one = {}
        for T in map(str, d['T']):
            ix = d['idx'][T]; out = []
            for k, grp in itertools.groupby(ix): out += [k, len(list(grp))]
            rle[T] = out
            one[T] = round(sum(1 for k in ix if len(d['sets'][k].split('+')) == 1 and d['sets'][k] in SOL) / len(ix), 3)
        rec['ss1'] = one                                        # area fraction of single-phase FCC / BCC / HCP
        rec['ph'] = sorted({p for st in d['sets'] for p in st.split('+')})
        json.dump(dict(s=s, T=d['T'], sets=d['sets'], rle=rle, mp=mp, meas=meas3.get(s, []), tier=rec['tier'], ov=rec.get('ov')),
                  open(f'{PUB}/terngrid/{s}.json', 'w'), separators=(',', ':'))
        nfiles += 1
    tidx[s] = rec
json.dump(dict(meta=dict(built=datetime.date.today().isoformat(), n=len(tidx), n_ok=nfiles, grid_step=1 / N, source=os.path.relpath(TERN, H),
                         note='binary-only extrapolation (Muggianu, no ternary parameters or compounds); tiers: A no intermetallic edge and no stable MP compound '
                              'with >= 3 of the elements, B intermetallic edges, C MP reports such a compound'),
               sys=tidx), open(f'{PUB}/data/ternindex.json', 'w'), separators=(',', ':'))
print('ternaries', len(tidx), 'ok', nfiles)

# ---------------------------------------------------------------- 4-6 element equiatomic scans
sets, setid, msys = [], {}, {}
os.makedirs(f'{PUB}/multigrid', exist_ok=True)
def sid(st):
    if st not in setid: setid[st] = len(sets); sets.append(st)
    return setid[st]
mfiles = {os.path.basename(f): f for f in glob.glob(f'{MC}/out/final/multi_fb/*.json')}   # final deterministic run (Rudra 160801)
T0 = None
for b, f in sorted(mfiles.items()):
    d = json.load(open(f)); s = d['system']; E = s.split('-'); g = d['gate']
    ok = bool(g.get('pass')) and 'error' not in d and d.get('res')
    rec = dict(ok=bool(ok), tier=tier(E), mp=len(mp_higher(E)))
    if g.get('unary_override'): rec['ov'] = g['unary_override']
    if not ok: rec['why'] = 'error' if (g.get('error') or 'error' in d) else sorted(g.get('failed_edges', {}))
    else:
        T0 = T0 or [r['T'] for r in d['res']]; assert [r['T'] for r in d['res']] == T0
        rec['k'] = []; rec['f'] = []
        for r in d['res']:
            nf = sorted(((p if nv == 1 else f'{p}*{nv}'), fr) for p, (fr, nv) in r['ph'].items())   # name, fraction; same order as the set
            rec['k'].append(sid('+'.join(n for n, _ in nf))); rec['f'].append([round(100 * fr) for _, fr in nf])
        json.dump(dict(s=s, k=rec['k'], f=rec.pop('f')), open(f'{PUB}/multigrid/{s}.json', 'w'), separators=(',', ':'))
        # single-solid-solution window: the longest run of consecutive temperatures whose whole set is one and the same
        # FCC / BCC / HCP solution (ties: the lower-temperature run); [T_lo, T_hi, phase] in K, absent if none
        best = None; i = 0
        for k, grp in itertools.groupby(rec['k']):
            n = len(list(grp))
            if sets[k] in SOL and (best is None or n > best[1] - best[0] + 1): best = (i, i + n - 1, sets[k])
            i += n
        if best: rec['ss'] = [T0[best[0]], T0[best[1]], best[2]]
        nsol = [sets[k] for k in rec['k'] if sets[k] in SOL]
        if nsol and (len(nsol) != (best[1] - best[0] + 1)): rec['ss_split'] = True   # single-SS temperatures outside the window exist
        kk = []
        for k, grp in itertools.groupby(rec['k']): kk += [k, len(list(grp))]
        rec['k'] = kk                                            # run-length: [set, run, set, run, ...] over meta.T
    msys[s] = rec
json.dump(dict(meta=dict(built=datetime.date.today().isoformat(), T=T0, palette=sorted({e for s in msys for e in s.split('-')}), n=len(msys),
                         n_ok=sum(r['ok'] for r in msys.values()), note='equiatomic; fractions in mol-% of atoms per phase name (vertices of one name summed)'),
               sets=sets, sys=msys), open(f'{PUB}/data/multieq.json', 'w'), separators=(',', ':'))
print('multi', len(msys), 'ok', sum(r['ok'] for r in msys.values()), 'sets', len(sets))

# ---------------------------------------------------------------- validation
CEN = json.load(open(f'{MC}/out/ternary_census.json')); assert CEN['source'].endswith('final/ternary_fb') and CEN['n'] == len(tidx), 'stale census'
def dirsum(d):   # md5 of the files' bytes concatenated in sorted-name order (= LC_ALL=C cat d/*.json | md5sum), and the count
    import hashlib; h = hashlib.md5(); fs = sorted(glob.glob(f'{d}/*.json'))
    for f in fs: h.update(open(f, 'rb').read())
    return dict(n=len(fs), md5=h.hexdigest())
V = json.load(open(f'{MC}/out/validation.json')); A = json.load(open(f'{MC}/out/analysis.json')); LQ = json.load(open(f'{MC}/out/liquidus_score.json'))
P = V['primary_th0.02']
rows = [dict(sys=r['system'], c=r['comp'], meas=r['meas'], pred=r['pred'], T=r['T'], rule=r['rule'], tier=tier(sorted(r['comp']))) for r in V['rows_primary']]
json.dump(dict(meta=dict(built=datetime.date.today().isoformat(), protocol='multicomp/LEDGER.md', inputs={k: sha(f'{MC}/out/{k}') for k in ('validation.json', 'analysis.json', 'liquidus_score.json')}),
               gates=dict(n=V['gates']['n'], n_pass=V['gates']['n_pass']), excluded=V['excluded_rows'],
               preregistered={k: P[k] for k in ('all', 'simple_edges', 'with_intermetallic_edges', 'baselines')},
               posthoc={**{k: A[k] for k in ('all', 'by_tier', 'simple_edges', 'with_intermetallic_edges', 'relaxed_B2_as_BCC_gaps_merged', 'ceiling_exact', 'false_IM', 'missed_IM', 'by_rule')},
                        # the fair within-tier comparator: the most common measured group in that tier (ties: alphabetical), and its share
                        'tier_majority': {t: (lambda c: [min(c, key=lambda g: (-c[g], g)), round(max(c.values()) / sum(c.values()), 4)])(collections.Counter(r['meas'] for r in rows if r['tier'] == t)) for t in 'ABC'}},
               population=json.load(open(f'{MC}/out/screen_summary.json')),
               census={k: CEN[k] for k in ('source', 'n', 'n_pass', 'causes', 'other_split')},
               runs={k: dirsum(f'{MC}/out/final/{k}') for k in ('ternary_fb', 'multi_fb')},
               liquidus={k: LQ[k] for k in ('n_systems', 'n_systems_pass_global', 'n_systems_pass_fallback', 'missing', 'primary', 'posthoc_without_flagged_Tl', 'with_fallback', 'outliers_high')},
               liquidus_rows=[dict(sys=r['sys'], n=r['n'], calc=r['calc'], meas=round(r['meas'], 1), rom=round(r['rom'], 1), fb=r['unary'] != 'global', flag=r['flag']) for r in LQ['rows']],
               rows=rows), open(f'{PUB}/data/mcvalid.json', 'w'), separators=(',', ':'), default=list)
print('validation rows', len(rows))
for p in ('data/ternindex.json', 'data/multieq.json', 'data/mcvalid.json'): print(p, os.path.getsize(f'{PUB}/{p}') // 1024, 'KB')
print('terngrid', sum(os.path.getsize(f) for f in glob.glob(f'{PUB}/terngrid/*.json')) // 1024, 'KB')
