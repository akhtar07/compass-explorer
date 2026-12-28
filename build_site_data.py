#!/usr/bin/env python3
"""build_site_data.py -- regenerate every data file of the explorer from the referee-2 revision
(labels v2.1, descriptors v9c, the stored LOEO out-of-fold runs and the result JSONs). Nothing is typed.

Run from compass-app/ with the pafi env:
    /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_site_data.py [--no-phase]

Writes (public/data unless noted):
  pairs.json          truth = v2.1 labels; D-block = COMPASS-9 v9 (+ legacy D9-D12); pred/prob = XGBoost on MAGPIE+hull
                      (LOEO, 10-seed mean); in_learning (false for the 7 Am systems); label provenance (v1.0, v1.1,
                      1/5/10 at.% and T_m/2 variants); assessment year; conformal sets (alpha 0.1)
  predictions.json    the ten stored XGBoost feature-set runs (4 dp) + conformal quantiles for MAGPIE+hull and
                      COMPASS-9+hull at alpha 0.2/0.1/0.05/0.01 (Mondrian by label, calibrated on the 963 OOF rows)
  benchmark.json      ladder, primary comparisons (Bonferroni), paired table, subsets, year strata, label variants,
                      ablation, controls, learners, multisource, LOFO, conformal, calibration, reliability, ladder of
                      descriptor versions, per-element LOEO F1
  attribution.json    per-system out-of-fold TreeSHAP of the COMPASS-9 model + grouped means + MAGPIE property ranks
  unassessed.json     1315 unassessed binaries: probabilities + conformal sets (r2_q22.py)
  meta.json           build stamp
  elements.json       adds a `compass` block per element (v9 inputs)
  ../phasegrid/<pair>.json, ../phase/<pair>.png   (unless --no-phase) from the pycalphad vertex grids
"""
import sys, os, json, math, re
from datetime import date
from pathlib import Path
import numpy as np, pandas as pd

HERE = Path(__file__).resolve().parent
H = HERE.parent
RD = H / 'referee2'
RO = RD / 'rudra_out'
DATA = HERE / 'public/data'
sys.path.insert(0, str(RD))
CLASSES = ['isomorphous', 'partial', 'immiscible', 'intermetallic']
J = lambda p: json.load(open(p))


def r4(v):
    return None if v is None or (isinstance(v, float) and not np.isfinite(v)) else round(float(v), 4)


def r3(v):
    return None if v is None or (isinstance(v, float) and not np.isfinite(v)) else round(float(v), 3)


def ci(c):
    return None if c is None else [r4(c[0]), r4(c[1])]


# ------------------------------------------------------------------ labels
LAB = pd.read_csv(H / 'data/processed/labels/phase_labels_970_v2.1.csv')
VAR = {'thr1': 'phase_labels_970_v2.1_thr1.csv', 'thr5': 'phase_labels_970_v2.1_thr5.csv',
       'thr10': 'phase_labels_970_v2.1_thr10.csv', 'halfTm': 'phase_labels_970_v2.1_halfTm.csv',
       'v2.0': 'phase_labels_970_v2.0.csv',
       'v1.1': 'phase_labels_970_v1.1.csv', 'v1.0': 'phase_labels_970.csv'}
VL = {k: pd.read_csv(H / 'data/processed/labels' / f).set_index('pair') for k, f in VAR.items()}
BOND = pd.read_csv(RD / 'descriptors/bonding_d912_v2.csv').set_index('pair')[['D9_icohp_gm', 'D10_icohp_dif', 'D11_icobi_gm', 'D12_icobi_dif']]
labset = lambda r: [c for c in CLASSES if int(r[f'y_{c}'])]
LEARN = LAB[(LAB.el_A != 'Am') & (LAB.el_B != 'Am')].reset_index(drop=True)
assert len(LEARN) == 963
idx963 = {p: i for i, p in enumerate(LEARN.pair)}
Y = LEARN[[f'y_{c}' for c in CLASSES]].to_numpy(int)


def year(stem):
    m = re.match(r'^[A-Za-z]+-(\d\d)', str(stem))
    if not m: return None
    y = int(m.group(1)); return 2000 + y if y <= 26 else 1900 + y


# ------------------------------------------------------------------ stored runs
SETS = J(RO / 'r2_prim_v9c_sets.json')
OOF = np.load(RO / 'r2_prim_v9c_sets_oof.npz')
SET_ORDER = ['e_a (s+p)', 'VEC', 'Miedema', 'COMPASS-9', 'MAGPIE', 'hull only', 'Miedema+hull', 'COMPASS-9+hull',
             'MAGPIE+hull', 'COMPASS+MAGPIE+hull']
SET_LABEL = {'e_a (s+p)': 'e/a (s+p)', 'e/a (s+p)': 'e/a (s+p)'}
P = {}
for k in SET_ORDER:
    src = 'e/a (s+p)' if k == 'e_a (s+p)' else k
    P[src] = OOF[k]
NAMES = list(P)
# gate: the stored runs reproduce the paper's macro-F1


def macro(Pm, Yt=Y):
    ok = ~np.isnan(Pm).any(1); f = []
    for c in range(4):
        yp = Pm[ok, c] >= 0.5; yt = Yt[ok, c] == 1
        tp = (yp & yt).sum(); fp = (yp & ~yt).sum(); fn = (~yp & yt).sum()
        f.append(0 if tp == 0 else 2 * tp / (2 * tp + fp + fn))
    return float(np.mean(f))


for k in NAMES:
    assert abs(macro(P[k]) - SETS['sets'][k]['macro']) < 1e-9, k
print('gate: stored runs reproduce r2_prim_v9c_sets.json for', len(NAMES), 'sets')
HEAD = 'MAGPIE+hull'


def conformal_q(Pm, alpha):
    ok = ~np.isnan(Pm).any(1); q = np.zeros((4, 2))
    for c in range(4):
        p, y = Pm[ok, c], Y[ok, c]
        for v in (0, 1):
            sc = (p if v == 0 else 1 - p)[y == v]; n = len(sc)
            q[c, v] = np.quantile(sc, min(1.0, np.ceil((n + 1) * (1 - alpha)) / n), method='higher')
    return q


def cset(p, q):
    """per class: 1 -> {yes}, 0 -> {no}, 2 -> {no, yes} (uncertain), 3 -> {} (empty)"""
    out = []
    for c in range(4):
        in0, in1 = p[c] <= q[c, 0], (1 - p[c]) <= q[c, 1]
        out.append(2 if in0 and in1 else 1 if in1 else 0 if in0 else 3)
    return out


ALPHAS = ['0.2', '0.1', '0.05', '0.01']
CQ = {s: {a: conformal_q(P[s], float(a)) for a in ALPHAS} for s in ['COMPASS-9+hull', 'MAGPIE+hull']}

# ------------------------------------------------------------------ descriptors v9
FEAT = pd.read_csv(RD / 'descriptors/features_compass_v9c.csv')
FEAT = FEAT[FEAT.pair_norm.isin(set(LAB.pair))].drop_duplicates('pair_norm').set_index('pair_norm')
print('descriptor rows after joining on the label file:', len(FEAT))
DMAP = {'D1': 'D1_eV', 'D2': 'D2_eV', 'D3': 'D3_eV', 'D4': 'D4', 'D5': 'D5_eV', 'D6': 'D6_eV', 'D7': 'D7', 'D8': 'D8',
        'D13': 'D13_group'}

# ------------------------------------------------------------------ pairs.json
site = J(DATA / 'pairs.json')
by = {p['pair']: p for p in site}
assert set(by) == set(LAB.pair), set(by) ^ set(LAB.pair)
n_changed = 0
for r in LAB.itertuples():
    s = by[r.pair]
    new = labset(r._asdict())
    if sorted(new) != sorted(s['truth']): n_changed += 1
    s['truth'] = new
    s['label_source'] = r.label_source
    s['tdb'] = r.tdb_stem
    s['year'] = year(r.tdb_stem)
    prov = {}
    for k, T in VL.items():
        if r.pair in T.index: prov[k] = labset(T.loc[r.pair])
    s['labels_alt'] = prov
    # descriptors: COMPASS-9 v9; keep legacy D9-D12 (per-element LOBSTER, not part of COMPASS-9)
    D = {k: None for k in ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13']}
    if r.pair in BOND.index:   # D9-D12 rebuilt from the Table S12 per-element values (referee3/r3_bonding_features.py)
        for k, c in zip(['D9', 'D10', 'D11', 'D12'], BOND.columns): D[k] = r4(BOND.loc[r.pair, c])
    if r.pair in FEAT.index:
        f = FEAT.loc[r.pair]
        for k, c in DMAP.items(): D[k] = r4(f[c])
        s['dom'] = [f['dom_A'], f['dom_B']]; s['channel'] = f['ctype']
    s['D'] = D
    if r.pair in idx963:
        i = idx963[r.pair]; p = P[HEAD][i]
        s['in_learning'] = True
        s['prob'] = {c: r4(p[k]) for k, c in enumerate(CLASSES)}
        s['pred'] = [c for k, c in enumerate(CLASSES) if p[k] >= 0.5]
        s['conformal'] = cset(p, CQ[HEAD]['0.1'])
    else:
        s['in_learning'] = False; s['prob'] = None; s['pred'] = []; s['conformal'] = None
    s.pop('provisional', None)
json.dump(site, open(DATA / 'pairs.json', 'w'), separators=(',', ':'))
print(f'pairs.json: {len(site)} systems; {n_changed} label sets changed from the previous site version')

# ------------------------------------------------------------------ predictions.json
pred = {'meta': {'date': date.today().isoformat(), 'script': 'build_site_data.py',
                 'source': 'referee2/rudra_out/r2_prim_v9c_sets_oof.npz',
                 'protocol': ('XGBoost one-vs-rest, leave-one-element-out (one fold per element; each system is held out '
                              'in the folds of both its elements and scored by the mean of the two held-out probabilities), '
                              'probabilities averaged over ten seeds; 963 systems (Am excluded). Hard predictions use 0.5.'),
                 'classes': CLASSES, 'n_pairs': len(LEARN), 'head': HEAD},
        'sets': NAMES,
        'n': {k: int(SETS['sets'][k]['n']) for k in NAMES},
        'conformal': {s: {a: CQ[s][a].round(6).tolist() for a in ALPHAS} for s in CQ},
        'pairs': {p: [[r4(P[k][i, c]) for c in range(4)] for k in NAMES] for p, i in idx963.items()}}
json.dump(pred, open(DATA / 'predictions.json', 'w'), separators=(',', ':'))
print('predictions.json', len(NAMES), 'sets')

# ------------------------------------------------------------------ benchmark.json
# benchmark.json carries 6 dp so the page's 3-dp display rounds once, as the paper's macros do
_r4_probs = r4
def r4(v):
    return None if v is None or (isinstance(v, float) and not np.isfinite(v)) else round(float(v), 6)
PR = J(RD / 'r2_primary_v9c.json')
ABL = J(RO / 'r2_prim_v9c_abl.json'); CTL = J(RO / 'r2_prim_v9c_ctl.json'); CONF = J(RO / 'r2_prim_v9c_conf.json')
SL = J(RO / 'r2_prim_v9c_shaplofo.json'); EX = J(RO / 'r2_prim_v9c_extra.json'); LADDER = J(RO / 'ladder_v2.1.json')
LS = J(RD / 'label_stats.json'); ACT = J(RD / 'r2_actinide.json'); ALIGN = J(RD / 'align_gates.json')
XV = J(RD / 'crossverify_3way.json')


def pair_rec(d):
    if d is None: return None
    o = {'n': d.get('n'), 'delta': r4(d['delta']), 'cluster': ci(d.get('ci95') or d.get('cluster_ci95')),
         'dyadic': ci(d.get('dyadic_ci95'))}
    if 'per_class_delta' in d:
        o['per_class'] = [{'delta': r4(a), 'cluster': ci(b)} for a, b in zip(d['per_class_delta'], d['per_class_ci95'])]
    if 'roc_delta' in d: o['roc'] = {'delta': r4(d['roc_delta']), 'cluster': ci(d['roc_ci95'])}
    if 'pr_delta' in d: o['pr'] = {'delta': r4(d['pr_delta'])}
    return o


def reliability(Pm, nb=10):
    ok = ~np.isnan(Pm).any(1); out = {}
    for c, cl in enumerate(CLASSES):
        p, y = Pm[ok, c], Y[ok, c]; b = np.minimum((p * nb).astype(int), nb - 1)
        out[cl] = {'mean_pred': [r3(p[b == k].mean()) if (b == k).any() else None for k in range(nb)],
                   'obs_freq': [r3(y[b == k].mean()) if (b == k).any() else None for k in range(nb)],
                   'count': [int((b == k).sum()) for k in range(nb)]}
    return out


S = SETS['sets']
bench = {
    'generated': {'date': date.today().isoformat(), 'script': 'build_site_data.py',
                  'sources': ['r2_prim_v9c_*.json', 'r2_primary_v9c.json', 'ladder_v2.1.json', 'label_stats.json']},
    'protocol': pred['meta']['protocol'],
    'classes': CLASSES, 'N': SETS['N'], 'prevalence': [r4(v) for v in SETS['prevalence']],
    'class_counts': SETS['class_counts'], 'cardinality': SETS['label_cardinality'],
    'sets': [{'key': k, 'n': S[k]['n'], 'macro': r4(S[k]['macro']), 'cluster': ci(S[k]['ci95']),
              'seed_sd': r4(S[k]['seed_sd']), 'per_class': [r4(v) for v in S[k]['per_class']],
              'later': r4(S[k]['later']), 'earlier': r4(S[k]['earlier']), 'fivefold': r4(S[k]['fivefold']),
              'roc_auc': r4(S[k]['roc_pr'][0]), 'pr_auc': r4(S[k]['roc_pr'][1]),
              'multilabel': {a: r4(b) for a, b in S[k]['multilabel'].items()},
              'brier': r4(PR['calibration'][k]['brier']), 'ece': r4(PR['calibration'][k]['ece'])} for k in NAMES],
    'trivial': {'always_majority': r4(SETS['trivial']['always_majority']['macro']),
                'random_at_prevalence': r4(SETS['trivial']['random_at_prevalence_expected_F1']['macro']),
                'hume_rothery_pair_mean': r4(SETS['hume_rothery']['pair_mean_15pct']['macro']),
                'hume_rothery_solvent': r4(SETS['hume_rothery']['solvent_15pct']['macro'])},
    'primary': {'m': PR['m'], 'level': r4(PR['bonferroni_level']),
                'rows': [{'name': k, 'desc': v['desc'], 'n': v['n'], 'delta': r4(v['delta']),
                          'cluster': ci(v['cluster_ci95']), 'cluster_bonf': ci(v['cluster_ci_bonf']),
                          'dyadic': ci(v['dyadic_ci95']), 'dyadic_bonf': ci(v['dyadic_ci_bonf'])}
                         for k, v in PR['primary'].items()]},
    'paired': {k: pair_rec(v) for k, v in SETS['paired'].items()},
    'subsets': {k: {'n': v['n'], **{s: r4(v[s]) for s in ['COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']},
                    'MAGPIE - COMPASS-9': pair_rec(v['MAGPIE - COMPASS-9'])} for k, v in SETS['subsets'].items()},
    'year': {k: ({'n': v['n'], 'magpie_hull_gain': pair_rec(v['magpie_hull_gain']), 'c9_hull_gain': pair_rec(v['c9_hull_gain'])}
                 if isinstance(v, dict) else v) for k, v in SETS['year'].items()},
    'ablation': {k: pair_rec(v) for k, v in ABL['ablation'].items()},
    'single': {k: r4(v['macro'] if isinstance(v, dict) else v) for k, v in ABL['single'].items()},
    'controls': {k: (pair_rec(v) if isinstance(v, dict) and 'delta' in v else None) for k, v in CTL['controls'].items()},
    'conditional': (lambda I: {'n_covered': I['n_covered'], 'icsd_eq_inter': I['frac_icsd_pos_eq_intermetallic'], 'rows': [
        ['MAGPIE + hull', 'MAGPIE', pair_rec(I['controls']['hull gain'])],
        ['MAGPIE + ICSD count', 'MAGPIE', pair_rec(I['controls']['MAGPIE+n_icsd'])],
        ['MAGPIE + hull + ICSD count', 'MAGPIE + ICSD count', pair_rec(I['controls']['hull gain given n_icsd'])],
        ['MAGPIE + hull, ICSD count = 0', 'MAGPIE', pair_rec(I['strata']['n_icsd = 0']['hull_gain'])],
        ['MAGPIE + hull, ICSD count > 0', 'MAGPIE', pair_rec(I['strata']['n_icsd > 0']['hull_gain'])],
        ['MAGPIE + hull + MP/JARVIS count', 'MAGPIE + MP/JARVIS count', pair_rec(I['mp_jarvis']['hull gain given n_entries(MP+JARVIS)'])]]})(J(RO / 'r2_prim_v9c_icsd.json')),
    'learners': {k: {s: (r4(v[s]) if not isinstance(v[s], dict) else pair_rec(v[s])) for s in v}
                 for k, v in EX['learners'].items()},
    'multisource': {k: {'n_min_hull': v.get('n_min_hull'), 'COMPASS-9 gain': pair_rec(v['COMPASS-9: gain']),
                        'MAGPIE gain': pair_rec(v['MAGPIE: gain'])} for k, v in EX['multisource'].items()},
    'lofo': {s: {f: ({'n': d['n'], 'macro': r4(d['macro'])} if isinstance(d, dict) else r4(d)) for f, d in fam.items()}
             for s, fam in SL['lofo'].items()},
    'conformal': {s: {a: {**{c: {k: r4(v) for k, v in d[c].items()} for c in CLASSES}, 'joint_cov': r4(d['joint_cov'])}
                      for a, d in al.items()} for s, al in CONF['conformal'].items()},
    'reliability': {k: reliability(P[k]) for k in ['COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']},
    'descriptor_ladder': [{'v': v, 'N': LADDER[v]['N'],
                           'COMPASS-9': [r4(LADDER[v]['COMPASS-9']['avg_mean']), r4(LADDER[v]['COMPASS-9']['avg_sd'])],
                           'COMPASS-9+hull': [r4(LADDER[v]['COMPASS-9+hull']['avg_mean']), r4(LADDER[v]['COMPASS-9+hull']['avg_sd'])]}
                          for v in ['v0', 'v1', 'v1.5', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v8h', 'v9', 'v9c', 'v9rc', 'v10sc', 'v10s2c', 'v10s2rc', 'v10tc'] if v in LADDER],
    'label_variants': {},
    'per_element': PR['per_element'],
    'actinide': {k: ACT[k] for k in ['n_actinide', 'n_rest', 'share_actinide', 'share_rest', 'n_systems']},
    'align': {k: ALIGN[k] for k in ALIGN if not isinstance(ALIGN[k], (list, dict))},
}
for tag, lab in [('v10_v9c_sets', 'v1.0 (manual, preliminary)'), ('v11_v9c_sets', 'v1.1 (manual, corrected)'),
                 ('thr5f_v9c_sets', 'v2.1, 5 at.%'), ('halfTmf_v9c_sets', 'v2.1, read at T_m/2')]:
    d = J(RO / f'r2_{tag}.json')
    bench['label_variants'][lab] = {k: r4(d['sets'][k]['macro']) for k in ['Miedema', 'COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']}
bench['label_variants']['v2.1, 2 at.% (primary)'] = {k: r4(S[k]['macro']) for k in ['Miedema', 'COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']}
bench['label_stats'] = {k: {'counts': v['counts'], 'single': v.get('single'), 'n': v['n']}
                        for k, v in LS.items() if k.endswith('/970')}
bench['audit_vs_v1.0'] = LS.get('audit_vs_v1.0')
bench['crossverify'] = XV.get('system_agreement')
json.dump(bench, open(DATA / 'benchmark.json', 'w'), separators=(',', ':'), default=float)
print('benchmark.json written')
r4 = _r4_probs                                                 # back to 4 dp for the per-system files

# ------------------------------------------------------------------ attribution.json
SH = np.load(RO / 'r2_prim_v9c_shaplofo_shap_oof.npy')        # (963, 4, 9) COMPASS-9 features, log-odds
FN = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D13']
MS = J(RD / 'r2_magpie_shap_v2.1.json')
attr = {'variant': SL['shap_oof']['variant'], 'model': 'XGBoost on COMPASS-9 (no hull)', 'features': FN,
        'grouped': {c: {k: r4(v) for k, v in d.items()} for c, d in SL['shap_oof']['grouped'].items()},
        'per_feature': {c: {k: r4(v) for k, v in d.items()} for c, d in SL['shap_oof']['per_feature'].items()},
        'magpie': {'variant': MS['variant'], 'rank_all': MS['rank_all'][:12],
                   'per_property': {c: dict(sorted(((k, r4(v)) for k, v in d.items()), key=lambda t: -t[1])[:8])
                                    for c, d in MS['per_property'].items()}},
        'pairs': {p: [[round(float(v), 3) for v in SH[i, c]] for c in range(4)] for p, i in idx963.items()}}
json.dump(attr, open(DATA / 'attribution.json', 'w'), separators=(',', ':'))
old_interp = DATA / 'interpretability.json'
if old_interp.exists(): old_interp.unlink()
print('attribution.json written; interpretability.json removed')

# ------------------------------------------------------------------ unassessed.json
QS = J(RD / 'q22_summary_v9c.json'); U = pd.read_csv(RD / 'q22_unassessed_predictions_v9c.csv')
SETC = {'no': 0, 'yes': 1, 'uncertain': 2, 'empty': 3}
def setcode(v):
    v = str(v).strip().lower()
    if v in SETC: return SETC[v]
    if '{0, 1}' in v or 'yes/no' in v or 'no/yes' in v or 'uncertain' in v: return 2
    return 3
codes_seen = set()
un = {'meta': {'alpha': QS['alpha'], 'n': QS['n_unassessed'], 'seeds': QS['seeds'], 'n_train': QS['n_train'],
               'models': {'MAGh': 'XGBoost on MAGPIE + hull (no bulk modulus), trained on all 963 labelled systems',
                          'C9h': 'XGBoost on COMPASS-9 + hull (no bulk modulus), trained on all 963 labelled systems'},
               'oof_macro': {'MAGh': r4(QS['MAGPIE+hull(no bulk)']['oof_macroF1']),
                             'C9h': r4(QS['COMPASS-9+hull(no bulk)']['oof_macroF1'])}},
      'pairs': {}}
for r in U.itertuples(index=False):
    d = r._asdict(); rec = {}
    for m in ['MAGh', 'C9h']:
        rec[m] = {'p': [r4(d[f'p_{c}_{m}']) for c in CLASSES], 'set': [setcode(d[f'set_{c}_{m}']) for c in CLASSES]}
        codes_seen |= {str(d[f'set_{c}_{m}']) for c in CLASSES}
    un['pairs'][d['pair']] = rec
json.dump(un, open(DATA / 'unassessed.json', 'w'), separators=(',', ':'))
print('unassessed.json', len(un['pairs']), 'systems; set codes seen', sorted(codes_seen))

# ------------------------------------------------------------------ elements.json: v9 inputs
sys.argv = [sys.argv[0]]
exec(open(RD / 'r2_descriptors.py').read().split("if __name__")[0])
V9 = J(RD / 'descriptors/paw_pbe_atomic_v9c.json')
AR = J(RO / 'vac/align_results.json')
EL = J(DATA / 'elements.json')
ed_ = pd.read_csv(H / 'element_data.csv').set_index('element')
n_el = 0
for e in V9:
    if e not in EL: continue
    k, eps = dominant(e, 9, V9)
    lv = {s: [o, r3(x)] for s, (o, x) in V9[e].items()}
    EL[e]['compass'] = {'dom': k, 'eps_dom': r3(eps), 'levels': lv, 'valence': valence(e, 9),
                        'r0': r3(r0_exp(e)), 'r_d': r3(rd(e, 9)), 'EN': r3(float(ed_.loc[e, 'allred_rochow_EN'])),
                        'group': int(ed_.loc[e, 'group']) if not pd.isna(ed_.loc[e, 'group']) else None,
                        'Vvac': r3(AR.get(e, {}).get('a15', {}).get('Vvac')), 'in_learning': e != 'Am'}
    n_el += 1
# per-element LOBSTER values: exactly the 38 of the paper (bonding_validation.json, Table S11); an older builder
# (build_webapp_data2.py) had left earlier-campaign values and four alkali values not in the paper
# (Sb, flagged as an inhomogeneous first shell and not used in D9-D12, is left out here as well)
_bv = J(H / 'bonding_validation.json'); BV = {e: v for e, v in _bv['per_element'].items() if e not in _bv['inhomogeneous_first_shell']}
for e in EL:
    EL[e].pop('ICOHP', None); EL[e].pop('ICOBI', None)
    if e in BV: EL[e]['ICOHP'] = BV[e]['icohp']; EL[e]['ICOBI'] = BV[e]['icobi']
json.dump(EL, open(DATA / 'elements.json', 'w'), separators=(',', ':'))
print('elements.json: compass block for', n_el, 'elements; LOBSTER values for', sum(e in BV for e in EL))

# ------------------------------------------------------------------ meta.json
meta = {'built': date.today().isoformat(), 'labels': 'v2.1 (algorithmic, pycalphad vertex grids, 2 at.%, 298 K, or the highest fully solid isotherm below it)',
        'descriptors': 'COMPASS-9 v9c (vacuum-aligned PBE centroids, all free atoms at ENMAX, Harrison SST r_d, Wigner-Seitz r0, |D7|)',
        'n_systems': len(LAB), 'n_learning': len(LEARN), 'n_elements': int(len(set(LAB.el_A) | set(LAB.el_B))),
        'paper_commit': os.environ.get('PAPER_COMMIT', ''), 'head_model': HEAD,
        'n_unassessed': len(un['pairs'])}
json.dump(meta, open(DATA / 'meta.json', 'w'), indent=1)
print('meta.json', meta)

