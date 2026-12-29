#!/usr/bin/env python3
"""build_explore.py -- data for the composition explorer of the multicomponent designer (F7). Writes public/data/explore.json.

Reads served files only (each has its own builder and verifier); adds nothing to them:
  multi.json      pair enthalpies, radii, VEC, T_m, the two rule definitions
  elements.json   atomic weight (MAGPIE AtomicWeight)
  engmat.json     element records: density, CO2 footprint of primary production (Nuss & Eckelman 2014, Table S38) with
                  the primary / supply-mix flag
  pairs.json, unassessed.json   binary phase-behaviour labels (CALPHAD, v2.1) and MAGPIE + hull probabilities
  mpea.json       measured multi-principal-element alloys (Borg et al. 2020, Machaka et al. 2021, both CC BY 4.0)
  alloyrecs.json  the dilute-alloy threshold

What is computed here
  el      per element: atomic weight A, density rho, CO2 {v, lca}; the browser forms the rule-of-mixtures density
          rho = sum(c A) / sum(c A / rho) and the mass-weighted CO2 from them.
  hits    how often the two served rules (Yang & Zhang 2012; Guo et al. 2011) agree with the phases reported for the
          measured rows, by row and by distinct composition, with intervals from a bootstrap that resamples element
          systems (rows of one system are not independent).
  roc     the exploratory comparison of VISION_PLAN F7: does the weight of intermetallic binary edges rank "a compound
          is reported" better than Omega, dH_mix or delta? Single scores and logistic models (folds grouped by element
          system), with system-bootstrap intervals and paired differences.
  edge_ref  quartiles of the intermetallic edge weight among measured compositions, for context on the page.
  al_line   Al_x(CoCrFeNi): what the rules and the edge weights say along the line, beside what was measured.

Phase grouping of a measured row (written for this file; the sources' own labels are served unchanged in mpea.json):
  Machaka: Im -> compound; BCC_SS, FCC_SS, FCC_PLUS_BCC -> solid solution only.
  Borg: the microstructure string split at '+'; only FCC / BCC / HCP -> solid solution only; any B2, L12, Laves or
  'Sec.' -> compound (an ordered, intermetallic or secondary phase is reported); 'Other' -> left out (not classifiable).
Rows without a reported phase, with fewer than 3 elements, with an element outside the tables, with a rule parameter
that cannot be computed, or with a largest atomic fraction above the dilute threshold are left out and counted.

Run: CUDA_VISIBLE_DEVICES="" OMP_NUM_THREADS=1 /home/faiz/softwares/mambaforge3/envs/pafi/bin/python scripts/build_explore.py
"""
import json, math, datetime, itertools
from pathlib import Path
import numpy as np
from scipy.stats import rankdata
from sklearn.linear_model import LogisticRegression

ROOT = Path(__file__).resolve().parent.parent; DATA = ROOT / 'public/data'
J = lambda n: json.load(open(DATA / f'{n}.json'))
MULTI, ELS, ENG, MPEA, UN = J('multi'), J('elements'), J('engmat'), J('mpea'), J('unassessed')
PAIRS = {p['pair']: p for p in J('pairs')}
DIL = J('alloyrecs')['meta']['dilute']['threshold']
YZ = next(r for r in MULTI['meta']['rules'] if r['id'] == 'yz'); GUO = next(r for r in MULTI['meta']['rules'] if r['id'] == 'guo')
CLASSES = ['isomorphous', 'partial', 'immiscible', 'intermetallic']
SEED, NBOOT, NFOLD = 20261229, 2000, 5

# ---------------------------------------------------------------- per-element inputs
eng_el = {m['name']: m for m in ENG['materials'] if m['family'] == 'element'}
el = {}
for s in sorted(MULTI['el']):
    m = eng_el.get(s); pr = m['props'] if m else {}
    co2 = pr.get('co2')
    el[s] = dict(A=ELS[s]['MAGPIE_AtomicWeight'], rho=pr['rho']['v'] if 'rho' in pr else None,
                 co2=dict(v=co2['v'], lca=co2['lca']) if co2 else None)

# ---------------------------------------------------------------- parameters of one composition (same definitions as build_multi_data.py)
mel, mdH, R = MULTI['el'], MULTI['dH'], MULTI['meta']['R']
def key(a, b): return '-'.join(sorted((a, b)))
def edge_s(a, b):
    k = key(a, b)
    if k in PAIRS: return [1.0 if c in PAIRS[k]['truth'] else 0.0 for c in CLASSES]
    if k in UN['pairs']: return list(UN['pairs'][k]['MAGh']['p'])
    return None
def params(c):
    E = sorted(e for e in c if c[e] > 0); t = sum(c[e] for e in E); c = {e: c[e] / t for e in E}
    if any(e not in mel for e in E): return None
    pr = list(itertools.combinations(E, 2))
    if any(mel[e][f] is None for e in E for f in ('r', 'Tm', 'VEC')) or any(key(a, b) not in mdH for a, b in pr): return None
    dS = -R * sum(x * math.log(x) for x in c.values())
    dH = sum(4 * mdH[key(a, b)] * c[a] * c[b] for a, b in pr)
    if dH == 0: return None
    rb = sum(c[e] * mel[e]['r'] for e in E); Tm = sum(c[e] * mel[e]['Tm'] for e in E)
    sw = sum(c[a] * c[b] for a, b in pr); w = [0.0] * 4; cov = 0.0
    for a, b in pr:
        s = edge_s(a, b)
        if s is None: continue
        cov += c[a] * c[b]
        for k in range(4): w[k] += c[a] * c[b] * s[k]
    return dict(dH=dH, delta=100 * math.sqrt(sum(c[e] * (1 - mel[e]['r'] / rb) ** 2 for e in E)), Omega=Tm * dS / abs(dH * 1000),
                VEC=sum(c[e] * mel[e]['VEC'] for e in E), wIso=w[0] / sw, wPart=w[1] / sw, wImm=w[2] / sw, wInter=w[3] / sw, cov=cov / sw, cmax=max(c.values()))

SS_TOK = {'FCC', 'BCC', 'HCP'}
def group(r):
    """(compound?, structure) of a measured row; None where it cannot be classified. structure: FCC / BCC / FB or None."""
    ph = r.get('ph')
    if not ph: return None
    if r['s'] == 'M':
        return {'Im': (1, None), 'BCC_SS': (0, 'BCC'), 'FCC_SS': (0, 'FCC'), 'FCC_PLUS_BCC': (0, 'FB')}[ph]
    t = {x.strip() for x in ph.split('+')}
    if 'Other' in t: return None
    if t - SS_TOK: return (1, None)
    return (0, {frozenset({'FCC'}): 'FCC', frozenset({'BCC'}): 'BCC', frozenset({'FCC', 'BCC'}): 'FB'}.get(frozenset(t)))
def guo_class(v): return 'FCC' if v >= GUO['fcc_min'] else 'BCC' if v < GUO['bcc_max'] else 'FB'

excl = dict(no_phase=0, not_classifiable=0, fewer_than_3_elements=0, not_computable=0, dilute=0)
rows = []; cmax_all = []
for r in MPEA['rows']:
    cmax_all.append(max(r['c'].values()))
    if not r.get('ph'): excl['no_phase'] += 1; continue
    g = group(r)
    if g is None: excl['not_classifiable'] += 1; continue
    if len(r['c']) < 3: excl['fewer_than_3_elements'] += 1; continue
    q = params(r['c'])
    if q is None: excl['not_computable'] += 1; continue
    if q['cmax'] > DIL + 1e-9: excl['dilute'] += 1; continue
    ck = ' '.join(f'{e}{round(x * 1e4)}' for e, x in sorted(r['c'].items()))
    rows.append(dict(sys=r['k'], ck=ck, src=r['s'], y=g[0], st=g[1], yz=int(q['Omega'] >= YZ['Omega_min'] and q['delta'] <= YZ['delta_max']), guo=guo_class(q['VEC']), **q))

# ---------------------------------------------------------------- system-clustered bootstrap
def boot_draws(systems, rng):
    """NBOOT resamples of the systems, as multiplicity vectors over the sorted system names."""
    names = sorted(set(systems)); ix = {s: i for i, s in enumerate(names)}
    draws = rng.multinomial(len(names), np.full(len(names), 1 / len(names)), size=NBOOT)
    return draws[:, [ix[s] for s in systems]].astype(float)   # NBOOT x n weights per record
def ci(v, stat, W):
    """[value, lo, hi]: the statistic of weighted records, with the 2.5 and 97.5 percentiles over the bootstrap weights W."""
    b = np.array([stat(w) for w in W]); b = b[~np.isnan(b)]
    return [round(float(v), 4), round(float(np.percentile(b, 2.5)), 4), round(float(np.percentile(b, 97.5)), 4)]
def ratio(num, den):   # weighted share: sum(w * num) / sum(w * den)
    return lambda w: (w @ num) / (w @ den) if (w @ den) > 0 else np.nan

def rule_table(recs, rng):
    y = np.array([r['y'] for r in recs], float); p = np.array([r['yz'] for r in recs], float); ss = 1 - y
    W = boot_draws([r['sys'] for r in recs], rng); one = np.ones(len(recs))
    tab = dict(tp=int((p * ss).sum()), fp=int((p * y).sum()), fn=int(((1 - p) * ss).sum()), tn=int(((1 - p) * y).sum()))
    out = dict(n=len(recs), n_systems=len({r['sys'] for r in recs}), n_ss=int(ss.sum()), **tab,
               precision=ci(tab['tp'] / (tab['tp'] + tab['fp']), ratio(p * ss, p), W),
               recall=ci(tab['tp'] / (tab['tp'] + tab['fn']), ratio(p * ss, ss), W),
               specificity=ci(tab['tn'] / (tab['tn'] + tab['fp']), ratio((1 - p) * y, y), W),
               accuracy=ci((tab['tp'] + tab['tn']) / len(recs), ratio(p * ss + (1 - p) * y, one), W),
               share_ss=ci(ss.mean(), ratio(ss, one), W))
    g = [r for r in recs if r['y'] == 0 and r['st']]
    hit = np.array([r['st'] == r['guo'] for r in g], float); Wg = boot_draws([r['sys'] for r in g], rng)
    conf = {}
    for r in g: conf.setdefault(r['st'], {}).setdefault(r['guo'], 0); conf[r['st']][r['guo']] += 1
    out['guo'] = dict(n=len(g), n_systems=len({r['sys'] for r in g}), n_ss_other_structure=int(ss.sum()) - len(g), table=conf, accuracy=ci(hit.mean(), ratio(hit, np.ones(len(g))), Wg))
    return out

# distinct compositions: a compound counts if any served row of that composition reports one; the structure is kept
# only when every solid-solution-only row of the composition names the same one
by = {}
for r in rows: by.setdefault(r['ck'], []).append(r)
comps = []
for ck in sorted(by):
    g = by[ck]; y = max(r['y'] for r in g); sts = {r['st'] for r in g if r['y'] == 0}
    comps.append({**g[0], 'y': y, 'st': (next(iter(sts)) if y == 0 and len(sts) == 1 else None), 'n_rows': len(g), 'conflict': len({r['y'] for r in g}) > 1})
rng = np.random.default_rng(SEED)
hits = dict(rows=rule_table(rows, rng), distinct=rule_table(comps, rng), n_conflict=sum(c['conflict'] for c in comps),
            by_source={s: dict(n=sum(r['src'] == s for r in rows), compound=sum(r['y'] for r in rows if r['src'] == s)) for s in 'BM'})

# ---------------------------------------------------------------- ranking test (distinct compositions)
def auc_w(score, y, w):
    """ROC AUC of weighted records (ties count half): P(score of a positive > score of a negative)."""
    m = w > 0; s, yy, ww = score[m], y[m], w[m]
    wp, wn = ww * yy, ww * (1 - yy)
    if wp.sum() == 0 or wn.sum() == 0: return np.nan
    o = np.argsort(s, kind='mergesort'); s, wp, wn = s[o], wp[o], wn[o]
    _, start, cnt = np.unique(s, return_index=True, return_counts=True)
    gp = np.add.reduceat(wp, start); gn = np.add.reduceat(wn, start)
    below = np.concatenate([[0], np.cumsum(gn)[:-1]])
    return float((gp * (below + 0.5 * gn)).sum() / (wp.sum() * wn.sum()))

def folds_of(systems):
    """Grouped folds, written out so the verifier can repeat them: systems sorted by size (largest first, then name),
    each put into the fold that holds the fewest compositions so far (lowest index on a tie)."""
    cnt = {}
    for s in systems: cnt[s] = cnt.get(s, 0) + 1
    load = [0] * NFOLD; f = {}
    for s in sorted(cnt, key=lambda s: (-cnt[s], s)):
        k = load.index(min(load)); f[s] = k; load[k] += cnt[s]
    return np.array([f[s] for s in systems])

def oof(Xm, y, fold):
    out = np.zeros(len(y))
    for k in range(NFOLD):
        tr, te = fold != k, fold == k
        mu, sd = Xm[tr].mean(0), Xm[tr].std(0)
        m = LogisticRegression(C=1.0, tol=1e-10, max_iter=5000).fit((Xm[tr] - mu) / sd, y[tr])
        out[te] = m.decision_function((Xm[te] - mu) / sd)
    return out

def roc_block(recs, rng, cv=True):
    y = np.array([r['y'] for r in recs], float); sysn = [r['sys'] for r in recs]
    col = lambda k: np.array([r[k] for r in recs], float)
    # directions fixed beforehand: a compound is expected for more intermetallic edge weight, less isomorphous edge
    # weight, smaller Omega, more negative dH_mix, larger delta
    S = dict(wInter=col('wInter'), wIso_neg=-col('wIso'), Omega_neg=-col('Omega'), dH_neg=-col('dH'), delta=col('delta'))
    S = {k: np.round(v, 9) for k, v in S.items()}   # weights that are equal up to rounding of the sums count as ties
    if cv:
        fold = folds_of(sysn)
        F = dict(cv_edge=np.c_[col('wInter'), col('wImm'), col('wIso')], cv_classic=np.c_[col('delta'), col('dH'), np.log(col('Omega'))])
        F['cv_both'] = np.c_[F['cv_edge'], F['cv_classic']]
        for k, Xm in F.items(): S[k] = oof(Xm, y, fold)
    W = boot_draws(sysn, rng); one = np.ones(len(y))
    out = dict(n=len(y), n_pos=int(y.sum()), n_systems=len(set(sysn)), auc={k: ci(auc_w(s, y, one), lambda w, s=s: auc_w(s, y, w), W) for k, s in S.items()})
    D = [('wInter', 'Omega_neg'), ('wInter', 'dH_neg'), ('wInter', 'delta')] + ([('cv_edge', 'cv_classic'), ('cv_both', 'cv_classic')] if cv else [])
    out['diff'] = {f'{a}__{b}': ci(auc_w(S[a], y, one) - auc_w(S[b], y, one), lambda w, a=a, b=b: auc_w(S[a], y, w) - auc_w(S[b], y, w), W) for a, b in D}
    if cv: out['fold_sizes'] = [int((fold == k).sum()) for k in range(NFOLD)]
    return out

roc = roc_block(comps, rng)
roc['share_fully_covered'] = round(float(np.mean([c['cov'] > 1 - 1e-9 for c in comps])), 4)
roc['sensitivity'] = dict(
    no_conflict=roc_block([c for c in comps if not c['conflict']], rng, cv=False),
    borg_rows_only=roc_block([c for c in comps if all(r['src'] == 'B' for r in by[c['ck']])], rng, cv=False),
    machaka_rows_only=roc_block([c for c in comps if all(r['src'] == 'M' for r in by[c['ck']])], rng, cv=False))
roc['method'] = dict(seed=SEED, n_boot=NBOOT, n_fold=NFOLD, interval='2.5 to 97.5 percentile of a bootstrap that resamples element systems; for the models the out-of-fold scores are resampled, the models are not refitted',
                     model='logistic regression (L2, C = 1), features standardised on the training folds', folds='grouped by element system',
                     features=dict(cv_edge=['wInter', 'wImm', 'wIso'], cv_classic=['delta', 'dH', 'ln Omega'], cv_both='all six'))

def quart(v): return [round(float(x), 4) for x in np.percentile(v, [10, 25, 50, 75, 90])]
edge_ref = dict(levels=[10, 25, 50, 75, 90], ss_only=quart([c['wInter'] for c in comps if c['y'] == 0]), compound=quart([c['wInter'] for c in comps if c['y'] == 1]),
                n_ss_only=sum(c['y'] == 0 for c in comps), n_compound=sum(c['y'] == 1 for c in comps))

# ---------------------------------------------------------------- Al_x(CoCrFeNi): rules and edges beside the measurements
AL = 'Al-Co-Cr-Fe-Ni'; others = ['Co', 'Cr', 'Fe', 'Ni']
line = []
for a in range(0, 101, 5):
    x = a / 100
    if x >= 1: break
    c = {'Al': x, **{e: (1 - x) / 4 for e in others}}
    q = params({e: v for e, v in c.items() if v > 0})
    E = sorted(e for e in c if c[e] > 0); pr = list(itertools.combinations(E, 2))
    wi = {key(p, q_): c[p] * c[q_] * edge_s(p, q_)[3] for p, q_ in pr}; tot = sum(wi.values())
    top = sorted(wi, key=lambda k: (-wi[k], k))[:2]
    line.append(dict(al=a, Omega=round(q['Omega'], 4), delta=round(q['delta'], 4), VEC=round(q['VEC'], 4), yz=bool(q['Omega'] >= YZ['Omega_min'] and q['delta'] <= YZ['delta_max']),
                     dilute=bool(q['cmax'] > DIL + 1e-9), wInter=round(q['wInter'], 4), al_edge_share=round(sum(v for k, v in wi.items() if 'Al' in k.split('-')) / tot, 4) if tot else None,
                     top=top, top_share=round(sum(wi[k] for k in top) / tot, 4) if tot else None))
bins = {}
for r in rows:
    if r['sys'] != AL: continue
    al = next(x for x in [float(t[2:]) / 1e4 for t in r['ck'].split() if t.startswith('Al')])
    b = min(int(al * 100 // 10) * 10, 90); d = bins.setdefault(b, dict(n=0, compound=0)); d['n'] += 1; d['compound'] += r['y']
yz_fail = [p['al'] for p in line if not p['yz'] and not p['dilute']]
al_line = dict(system=AL, line=line, measured_by_al_bin={f'{b}-{b + 10}': v for b, v in sorted(bins.items())},
               yz_first_fail_al=min(yz_fail) if yz_fail else None,
               note='Al at.% with Co, Cr, Fe, Ni in equal shares. measured_by_al_bin: served rows of the five-element system by Al content (at.%, lower edge included), with the number that report a compound.')

cm = np.array(cmax_all)
meta = dict(
    built=datetime.date.today().isoformat(),
    inputs=['multi.json', 'elements.json', 'engmat.json', 'pairs.json', 'unassessed.json', 'mpea.json', 'alloyrecs.json'],
    sources=dict(A='MAGPIE AtomicWeight table (elements.json)', rho='density of the pure element at room temperature (engmat.json element records, from ashby_elements.json)',
                 co2='Nuss & Eckelman, PLoS ONE 9, e101298 (2014), Table S38, CC BY 4.0 (engmat.json element records): kg CO2e per kg; lca says whether the value is primary production or a supply-mix row',
                 measured='Borg et al., Sci. Data 7, 430 (2020) and Machaka et al., Data in Brief 38, 107346 (2021), both CC BY 4.0 (mpea.json)'),
    formulas=dict(rho='sum(c_i A_i) / sum(c_i A_i / rho_i): volumes of the pure elements added, no excess volume', co2='sum(w_i CO2_i), w_i = c_i A_i / sum(c A)',
                  edge='w_k = sum_ij c_i c_j s_ij[k] / sum_ij c_i c_j; s = 1 or 0 from the CALPHAD label of an assessed edge, the MAGPIE + hull probability for an unassessed edge',
                  dist='half the summed |dc| to the nearest distinct measured composition whose elements all lie in the chosen set'),
    n_rows=len(MPEA['rows']), n_used=len(rows), excluded=excl, n_distinct=len(comps), n_systems=len({r['sys'] for r in rows}),
    dilute_threshold=DIL,
    cmax=dict(level=0.95, q=round(float(np.percentile(cm, 95)), 4), share_le_threshold=round(float((cm <= DIL + 1e-9).mean()), 4),
              note='largest atomic fraction of every served measured row: `level` of the rows lie at or below q'),
    grouping='compound = an ordered, intermetallic or secondary phase is reported (Machaka: Im; Borg: any phase other than FCC, BCC, HCP); rows marked Other, without a phase, with fewer than 3 elements, not computable or dilute are left out',
    rules=[dict(id=r['id'], name=r['name'], cite=r['cite']) for r in (YZ, GUO)])
out = dict(meta=meta, el=el, hits=hits, roc=roc, edge_ref=edge_ref, al_line=al_line)
json.dump(out, open(DATA / 'explore.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(json.dumps(dict(meta={k: meta[k] for k in ('n_rows', 'n_used', 'excluded', 'n_distinct', 'n_systems', 'cmax')}, hits=hits, roc=roc, edge_ref=edge_ref), indent=1))
print('al_line', json.dumps(al_line))
print('elements without density:', [s for s in el if el[s]['rho'] is None], 'without CO2:', [s for s in el if el[s]['co2'] is None])
