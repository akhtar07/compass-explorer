#!/usr/bin/env python3
"""Independent verification of the composition explorer (F7): public/data/explore.json (scripts/build_explore.py) and the
browser arithmetic of src/lib/explore.js. Shares no code with the builder and does not use scikit-learn.

A. explore.json re-derived from the served files: the per-element table; every count of the rule tables (Yang & Zhang,
   Guo) by row and by distinct composition; every ROC AUC (pair counting instead of the builder's rank sums); the
   grouped folds from their written rule and the logistic models by a Newton solver written here; the quantiles; the
   Al_x(CoCrFeNi) line. Bootstrap intervals are redrawn with another seed and must agree within TOL_CI.
B. JS against Python on the whole enumerated grid (scripts/explore_harness.mjs runs the module the page bundles): the
   grid itself, every column (array formulas here, loops there), the screen status of every point and the stage counts,
   the Pareto set against a brute-force search, for three reference systems at 5 at.% and for systems chosen from the
   data to contain an unassessed edge, an element without a CO2 value and one with a supply-mix value, with bounds.
   Also: the grid count against the closed form, the 6-element count, the ternary section, the edge explanation,
   params() against the reference alloys of multi.json, the coarser-step fallback.
   Raw-material cost column: recomputed here from the element prices of cost.json (usd_kg_raw; verify_cost.py re-derives
   those from the USGS file) with mass fractions from the atomic masses of elements.json; a composition with an element
   that has no price has no value (never a lower bound), is "not assessable" under a cost range and is left out of a
   Pareto set; systems with an unpriced element are chosen from the data. The column is also compared with the
   designer's mixCost() of src/lib/cost.js for the same compositions, and its two-significant-figure USD and INR display
   values with decimal rounding done here.
C. Acceptance checks of VISION_PLAN F7: the measured Cantor alloy and NbMoTaW pass the default screen of their systems;
   Al-rich AlCoCrFeNi compositions are flagged (stated below exactly as checked).
D. --mutate: each listed change of explore.js and of explore.json must be caught by A, B or C.

Run: CUDA_VISIBLE_DEVICES="" OMP_NUM_THREADS=1 /home/faiz/softwares/mambaforge3/envs/pafi/bin/python scripts/verify_explore.py [--mutate]
"""
import json, math, sys, copy, subprocess, tempfile, shutil, datetime, random
from decimal import Decimal, ROUND_HALF_EVEN
from itertools import combinations
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / 'src/lib/explore.js'; HARN = ROOT / 'scripts/explore_harness.mjs'; DATA = ROOT / 'public/data'
J = lambda n: json.load(open(DATA / f'{n}.json'))
MULTI, ELEMENTS, ENG, MPEA, UN, RECS, COST = J('multi'), J('elements'), J('engmat'), J('mpea'), J('unassessed'), J('alloyrecs'), J('cost')
PRICE = {e: v['usd_kg_raw'] for e, v in COST['elements'].items()}   # USD/kg, unrounded; an element that is not here has no price
FXR = COST['meta']['fx']['mean']
def sig2(x):
    d = Decimal(repr(float(x))); return float(d.quantize(Decimal(1).scaleb(d.adjusted() - 1), rounding=ROUND_HALF_EVEN)) if x else 0.0
TRUTH = {p['pair']: p['truth'] for p in J('pairs')}
CL = ['isomorphous', 'partial', 'immiscible', 'intermetallic']
THR = RECS['meta']['dilute']['threshold']
RULE = {r['id']: r for r in MULTI['meta']['rules']}
TOL_CI = 0.02; RTOL = 1e-9; CAP = 50000   # point cap used in the size-fallback test

def node(calls, module=None, data=None):
    r = subprocess.run(['node', str(HARN), str(module or LIB), str(data or DATA)], input=json.dumps(calls), capture_output=True, text=True, timeout=900)
    if r.returncode: raise RuntimeError(r.stderr[:800])
    return json.loads(r.stdout)

# ======================================================================= A. explore.json
def el_table():
    eng = {m['name']: m['props'] for m in ENG['materials'] if m['family'] == 'element'}
    out = {}
    for s in MULTI['el']:
        p = eng.get(s, {})
        out[s] = {'A': ELEMENTS[s]['MAGPIE_AtomicWeight'], 'rho': p.get('rho', {}).get('v'), 'co2': ({'v': p['co2']['v'], 'lca': p['co2']['lca']} if 'co2' in p else None)}
    return out

def pk(a, b): return f'{a}-{b}' if a < b else f'{b}-{a}'
def edge_vec(a, b):
    k = pk(a, b)
    if k in TRUTH: return np.array([float(c in TRUTH[k]) for c in CL]), 'assessed'
    if k in UN['pairs']: return np.array(UN['pairs'][k]['MAGh']['p'], float), 'pred'
    return np.full(4, np.nan), 'none'

class Sys:
    """Array implementation of every column for one element set (fractions F: N x n)."""
    def __init__(self, els, X):
        self.E = sorted(set(els)); n = self.n = len(self.E); me = MULTI['el']
        g = lambda f: np.array([np.nan if me.get(e, {}).get(f) is None else me[e][f] for e in self.E], float)
        self.r, self.Tm, self.VEC, self.X = g('r'), g('Tm'), g('VEC'), g('X')
        xe = X['el']
        self.A = np.array([xe[e]['A'] for e in self.E], float)
        self.rho = np.array([np.nan if xe[e]['rho'] is None else xe[e]['rho'] for e in self.E], float)
        self.co2 = np.array([np.nan if xe[e]['co2'] is None else xe[e]['co2']['v'] for e in self.E], float)
        self.mix = np.array([bool(xe[e]['co2']) and xe[e]['co2']['lca'] == 'supply_mix' for e in self.E])
        self.price = np.array([PRICE.get(e, np.nan) for e in self.E], float)
        self.AW = np.array([ELEMENTS[e]['MAGPIE_AtomicWeight'] for e in self.E], float)       # atomic masses read again from elements.json for the cost column
        self.pairs = list(combinations(range(n), 2))
        self.dH = np.array([MULTI['dH'].get(pk(self.E[i], self.E[j]), np.nan) for i, j in self.pairs], float)
        ev = [edge_vec(self.E[i], self.E[j]) for i, j in self.pairs]
        self.S = np.array([v for v, _ in ev]); self.kind = [k for _, k in ev]
        seen = {}
        for row in MPEA['rows']:
            if not set(row['c']) <= set(self.E): continue
            c = [row['c'].get(e, 0.0) for e in self.E]; k = tuple(round(x * 1e4) for x in c)
            m = seen.setdefault(k, {'c': c, 'n': 0, 'ph': set()}); m['n'] += 1
            ph = row.get('ph') or row.get('micro') or ''
            if ph: m['ph'].add(ph)
        self.meas = list(seen.values()); self.MC = np.array([m['c'] for m in self.meas], float).reshape(-1, n)

    def cols(self, F):
        F = np.asarray(F, float); pres = F > 0
        def mean(v):   # composition average over the elements present; NaN when a present element has no value
            return np.where((pres & np.isnan(v)).any(1), np.nan, np.where(pres, F * np.nan_to_num(v), 0).sum(1))
        with np.errstate(divide='ignore', invalid='ignore'):
            o = {'dS': -MULTI['meta']['R'] * np.where(pres, F * np.log(np.where(pres, F, 1)), 0).sum(1)}
            W = np.array([F[:, i] * F[:, j] for i, j in self.pairs]).T          # N x pairs
            act = W > 0
            o['dH'] = np.where((act & np.isnan(self.dH)).any(1), np.nan, (4 * W * np.nan_to_num(self.dH)).sum(1))
            rb = mean(self.r)
            o['delta'] = np.where(np.isnan(rb), np.nan, 100 * np.sqrt(np.where(pres, F * (1 - np.nan_to_num(self.r) / rb[:, None]) ** 2, 0).sum(1)))
            o['Tm'] = mean(self.Tm)
            o['Omega'] = np.where(o['dH'] == 0, np.nan, o['Tm'] * o['dS'] / np.abs(o['dH'] * 1000))
            o['VEC'] = mean(self.VEC)
            xb = mean(self.X)
            o['dX'] = np.where(np.isnan(xb), np.nan, np.sqrt(np.where(pres, F * (np.nan_to_num(self.X) - xb[:, None]) ** 2, 0).sum(1)))
            mass = (F * self.A).sum(1); w = F * self.A / mass[:, None]
            o['rho'] = np.where((pres & np.isnan(self.rho)).any(1), np.nan, 1 / np.where(pres, w / np.nan_to_num(self.rho, nan=1.0), 0).sum(1))
            call = np.where((pres & np.isnan(self.co2)).any(1), np.nan, np.where(pres, w * np.nan_to_num(self.co2), 0).sum(1))
            o['co2all'] = call; o['mixw'] = (w * self.mix).sum(1)
            o['co2'] = np.where((pres & self.mix).any(1), np.nan, call)
            wm = F * self.AW; wm = wm / wm.sum(1)[:, None]                                      # mass fractions
            o['cost'] = np.where((pres & np.isnan(self.price)).any(1), np.nan, np.where(pres, wm * np.nan_to_num(self.price), 0).sum(1))
            sw = W.sum(1)
            cov = np.array([k != 'none' for k in self.kind])
            for name, k in (('wIso', 0), ('wPart', 1), ('wImm', 2), ('wInter', 3)):
                o[name] = (W[:, cov] * self.S[cov, k]).sum(1) / sw if cov.any() else np.zeros(len(F)) / sw
            o['wPred'] = W[:, [k == 'pred' for k in self.kind]].sum(1) / sw
            o['wNone'] = W[:, ~cov].sum(1) / sw
        if len(self.MC):
            d = np.abs(F[:, None, :] - self.MC[None, :, :]).sum(2)
            o['near'] = d.argmin(1).astype(float); o['dist'] = d.min(1) / 2
        else: o['near'] = np.full(len(F), -1.0); o['dist'] = np.full(len(F), np.nan)
        o['cmax'] = F.max(1)
        return o

def grid_units(step, lo, hi):
    tot = round(100 / step); n = len(lo)
    L = [max(0, math.ceil(a / step - 1e-9)) for a in lo]; H = [min(tot, math.floor(b / step + 1e-9)) for b in hi]
    out = []
    def rec(i, left, cur):
        if i == n - 1:
            if L[i] <= left <= H[i]: out.append(cur + [left])
            return
        for u in range(L[i], min(H[i], left) + 1): rec(i + 1, left - u, cur + [u])
    rec(0, tot, [])
    return np.array(out, int).reshape(-1, n), tot

def status(cols, scr):
    """0 pass, 1 dilute, 2 rule not computable, 3 fails Yang-Zhang, 4 outside the VEC band, 5 not assessable, 6 outside a range."""
    N = len(cols['cmax']); st = np.zeros(N, int); yz, guo = RULE['yz'], RULE['guo']
    vband = scr.get('vec') and scr['vec'] != 'any'
    with np.errstate(invalid='ignore'):
        vc = np.where(cols['VEC'] >= guo['fcc_min'], 'fcc', np.where(cols['VEC'] < guo['bcc_max'], 'bcc', 'mixed'))
        rg = [(k, v) for k, v in (scr.get('ranges') or {}).items() if v and (v[0] is not None or v[1] is not None)]
        na = np.zeros(N, bool); outside = np.zeros(N, bool)
        for k, (a, b) in rg:
            na |= np.isnan(cols[k])
            if a is not None: outside |= cols[k] < a
            if b is not None: outside |= cols[k] > b
        for code, cond in ((6, outside), (5, na),
                           (4, (vc != scr.get('vec')) if vband else np.zeros(N, bool)),
                           (3, ~((cols['Omega'] >= yz['Omega_min']) & (cols['delta'] <= yz['delta_max'])) if scr.get('yz') else np.zeros(N, bool)),
                           (2, ((np.isnan(cols['Omega']) | np.isnan(cols['delta'])) if scr.get('yz') else np.zeros(N, bool)) | (np.isnan(cols['VEC']) if vband else np.zeros(N, bool))),
                           (1, cols['cmax'] > THR + 1e-9)):
            st[cond] = code        # later (earlier-stage) codes overwrite: the first failing stage wins
    return st

def pareto_brute(x, y, dx, dy, idx):
    idx = [q for q in idx if not (math.isnan(x[q]) or math.isnan(y[q]))]
    if not idx: return []
    a = dx * np.array([x[q] for q in idx]); b = dy * np.array([y[q] for q in idx])
    dom = ((a[None, :] >= a[:, None]) & (b[None, :] >= b[:, None]) & ((a[None, :] > a[:, None]) | (b[None, :] > b[:, None]))).any(1)
    return sorted(q for q, d in zip(idx, dom) if not d)

# ---- measured rows, rule tables and the ranking test
def classify(r):
    ph = r.get('ph')
    if not ph: return 'no_phase'
    if r['s'] == 'M': return {'Im': ('C', None), 'BCC_SS': ('S', 'BCC'), 'FCC_SS': ('S', 'FCC'), 'FCC_PLUS_BCC': ('S', 'FB')}[ph]
    tok = [t.strip() for t in ph.split('+')]
    if 'Other' in tok: return 'not_classifiable'
    if any(t not in ('FCC', 'BCC', 'HCP') for t in tok): return ('C', None)
    u = set(tok)
    return ('S', 'FCC' if u == {'FCC'} else 'BCC' if u == {'BCC'} else 'FB' if u == {'FCC', 'BCC'} else None)

_MEMO = {}   # recomputed quantities do not depend on explore.json, so mutation runs reuse them
def measured_table():
    """One record per usable measured row, parameters from the array implementation above (element table re-derived here)."""
    if 'recs' in _MEMO: return _MEMO['recs']
    X = {'el': el_table()}
    recs = []; excl = dict(no_phase=0, not_classifiable=0, fewer_than_3_elements=0, not_computable=0, dilute=0); cache = {}
    for r in MPEA['rows']:
        g = classify(r)
        if isinstance(g, str): excl[g] += 1; continue
        if len(r['c']) < 3: excl['fewer_than_3_elements'] += 1; continue
        E = sorted(r['c'])
        if any(e not in MULTI['el'] for e in E): excl['not_computable'] += 1; continue
        S = cache.setdefault(tuple(E), Sys(E, X)); t = sum(r['c'].values())
        c = S.cols([[r['c'][e] / t for e in E]]); v = {k: float(a[0]) for k, a in c.items()}
        if any(math.isnan(v[k]) for k in ('Omega', 'delta', 'VEC')): excl['not_computable'] += 1; continue
        if v['cmax'] > THR + 1e-9: excl['dilute'] += 1; continue
        recs.append(dict(sys=r['k'], ck=tuple((e, round(r['c'][e] * 1e4)) for e in E), src=r['s'], comp=g[0] == 'C', st=g[1], v=v,
                         yz=v['Omega'] >= RULE['yz']['Omega_min'] and v['delta'] <= RULE['yz']['delta_max'],
                         guo='FCC' if v['VEC'] >= RULE['guo']['fcc_min'] else 'BCC' if v['VEC'] < RULE['guo']['bcc_max'] else 'FB'))
    _MEMO['recs'] = (recs, excl)
    return recs, excl

def distinct(recs):
    by = {}
    for r in recs: by.setdefault(r['ck'], []).append(r)
    out = []
    for ck in by:
        g = by[ck]; comp = any(r['comp'] for r in g); sts = {r['st'] for r in g if not r['comp']}
        out.append({**g[0], 'comp': comp, 'st': (list(sts)[0] if not comp and len(sts) == 1 else None), 'conflict': len({r['comp'] for r in g}) > 1, 'srcs': {r['src'] for r in g}})
    return out

def auc_pairs(s, y, w=None):
    """P(score of a compound-containing record > score of a solid-solution one) + half the ties, by counting pairs."""
    s = np.asarray(s, float); y = np.asarray(y, bool); w = np.ones(len(s)) if w is None else w
    p, n = s[y], s[~y]; wp, wn = w[y], w[~y]
    if wp.sum() == 0 or wn.sum() == 0: return np.nan
    g = (p[:, None] > n[None, :]) + 0.5 * (p[:, None] == n[None, :])
    return float(wp @ g @ wn / (wp.sum() * wn.sum()))

def newton_logit(Xm, y, C=1.0):
    """minimise 0.5 |w|^2 + C * sum(log(1 + exp(-t z))), t = +-1, z = Xw + b (intercept not penalised)."""
    n, d = Xm.shape; A = np.c_[Xm, np.ones(n)]; th = np.zeros(d + 1); reg = np.r_[np.ones(d), 0.0]
    for _ in range(200):
        z = A @ th; p = 1 / (1 + np.exp(-z))
        grad = C * A.T @ (p - y) + reg * th
        H = C * (A * (p * (1 - p))[:, None]).T @ A + np.diag(reg)
        stp = np.linalg.solve(H, grad); th -= stp
        if np.abs(stp).max() < 1e-12: break
    return th

def folds(systems, nf):
    size = {}
    for s in systems: size[s] = size.get(s, 0) + 1
    load = [0] * nf; where = {}
    for s in sorted(size, key=lambda s: (-size[s], s)):
        k = min(range(nf), key=lambda i: (load[i], i)); where[s] = k; load[k] += size[s]
    return np.array([where[s] for s in systems]), load

def scores(recs, nf, cv):
    y = np.array([r['comp'] for r in recs]); v = lambda k: np.array([r['v'][k] for r in recs])
    S = {'wInter': v('wInter'), 'wIso_neg': -v('wIso'), 'Omega_neg': -v('Omega'), 'dH_neg': -v('dH'), 'delta': v('delta')}
    S = {k: np.round(a, 9) for k, a in S.items()}   # equal weights reached by different sums must count as ties
    load = None
    if cv:
        f, load = folds([r['sys'] for r in recs], nf)
        feats = {'cv_edge': np.c_[v('wInter'), v('wImm'), v('wIso')], 'cv_classic': np.c_[v('delta'), v('dH'), np.log(v('Omega'))]}
        feats['cv_both'] = np.c_[feats['cv_edge'], feats['cv_classic']]
        for name, Xm in feats.items():
            z = np.zeros(len(y))
            for k in range(nf):
                tr = f != k; mu = Xm[tr].mean(0); sd = Xm[tr].std(0)
                th = newton_logit((Xm[tr] - mu) / sd, y[tr].astype(float))
                z[~tr] = np.c_[(Xm[~tr] - mu) / sd, np.ones((~tr).sum())] @ th
            S[name] = z
    return y, S, load

def cluster_ci(systems, stat, rng, B=1000):
    names = sorted(set(systems)); ix = np.array([names.index(s) for s in systems]); vals = []
    for _ in range(B):
        m = np.bincount(rng.integers(0, len(names), len(names)), minlength=len(names))[ix].astype(float)
        x = stat(m)
        if not np.isnan(x): vals.append(x)
    return np.percentile(vals, 2.5), np.percentile(vals, 97.5)

def check_data(X, full=True):
    """Problems found in explore.json (X). full=False skips the bootstrap intervals (used for most mutations)."""
    bad = []
    def near(name, got, want, tol=1.5e-4):
        if got is None or want is None or abs(got - want) > tol: bad.append(f'{name}: file {got} vs recomputed {want}')
    def triple(name, t, value, stat=None, systems=None, tol=6e-5):
        near(name, t[0], round(value, 4), tol)
        if not (t[1] <= t[0] <= t[2]): bad.append(f'{name}: value outside its interval')
        if full and stat is not None:
            if name not in _MEMO: _MEMO[name] = cluster_ci(systems, stat, np.random.default_rng(777))
            lo, hi = _MEMO[name]
            if abs(lo - t[1]) > TOL_CI or abs(hi - t[2]) > TOL_CI: bad.append(f'{name}: interval {t[1:]} vs redrawn [{lo:.4f}, {hi:.4f}]')
    # --- elements
    ref = el_table()
    if X['el'] != ref: bad.append('el table differs: ' + ', '.join(s for s in ref if X['el'].get(s) != ref[s])[:120])
    # --- population
    recs, excl = measured_table(); comps = distinct(recs); m = X['meta']
    for k, v in (('n_rows', len(MPEA['rows'])), ('n_used', len(recs)), ('n_distinct', len(comps)), ('n_systems', len({r['sys'] for r in recs})), ('dilute_threshold', THR)):
        if m[k] != v: bad.append(f'meta.{k}: {m[k]} vs {v}')
    if m['excluded'] != excl: bad.append(f'meta.excluded {m["excluded"]} vs {excl}')
    cm = np.array([max(r['c'].values()) for r in MPEA['rows']])
    near('cmax.q', m['cmax']['q'], float(np.percentile(cm, 100 * m['cmax']['level']))); near('cmax.share', m['cmax']['share_le_threshold'], float((cm <= THR + 1e-9).mean()))
    if [r['id'] for r in m['rules']] != ['yz', 'guo'] or any(r['name'] != RULE[r['id']]['name'] or r['cite'] != RULE[r['id']]['cite'] for r in m['rules']): bad.append('meta.rules do not match multi.json')
    # --- rule tables
    H = X['hits']
    for label, R in (('rows', recs), ('distinct', comps)):
        T = H[label]; sysn = [r['sys'] for r in R]
        ss = np.array([not r['comp'] for r in R], float); p = np.array([r['yz'] for r in R], float); y = 1 - ss; one = np.ones(len(R))
        cnt = dict(n=len(R), n_systems=len(set(sysn)), n_ss=int(ss.sum()), tp=int((p * ss).sum()), fp=int((p * y).sum()), fn=int(((1 - p) * ss).sum()), tn=int(((1 - p) * y).sum()))
        for k, v in cnt.items():
            if T[k] != v: bad.append(f'hits.{label}.{k}: {T[k]} vs {v}')
        sh = lambda a, b: (lambda w: (w @ a) / (w @ b) if (w @ b) > 0 else np.nan)
        for k, a, b in (('precision', p * ss, p), ('recall', p * ss, ss), ('specificity', (1 - p) * y, y), ('accuracy', p * ss + (1 - p) * y, one), ('share_ss', ss, one)):
            triple(f'hits.{label}.{k}', T[k], a.sum() / b.sum(), sh(a, b), sysn)
        G = [r for r in R if not r['comp'] and r['st']]; tab = {}
        for r in G: tab.setdefault(r['st'], {}); tab[r['st']][r['guo']] = tab[r['st']].get(r['guo'], 0) + 1
        g = T['guo']
        if g['table'] != tab or g['n'] != len(G) or g['n_systems'] != len({r['sys'] for r in G}) or g['n_ss_other_structure'] != int(ss.sum()) - len(G): bad.append(f'hits.{label}.guo counts differ')
        hit = np.array([r['st'] == r['guo'] for r in G], float)
        triple(f'hits.{label}.guo.accuracy', g['accuracy'], hit.mean(), sh(hit, np.ones(len(G))), [r['sys'] for r in G])
    if H['n_conflict'] != sum(c['conflict'] for c in comps): bad.append('hits.n_conflict')
    for s in 'BM':
        if H['by_source'][s] != dict(n=sum(r['src'] == s for r in recs), compound=sum(r['comp'] for r in recs if r['src'] == s)): bad.append(f'hits.by_source.{s}')
    # --- ranking test
    RO = X['roc']; nf = RO['method']['n_fold']
    def block(name, T, R, cv):
        if ('scores', name, nf) not in _MEMO: _MEMO[('scores', name, nf)] = scores(R, nf, cv)
        y, S, load = _MEMO[('scores', name, nf)]; sysn = [r['sys'] for r in R]
        if (T['n'], T['n_pos'], T['n_systems']) != (len(R), int(y.sum()), len(set(sysn))): bad.append(f'{name}: n / n_pos / n_systems')
        if cv and T['fold_sizes'] != load: bad.append(f'{name}: fold sizes {T["fold_sizes"]} vs {load}')
        if set(T['auc']) != set(S): bad.append(f'{name}: score list'); return
        for k, s in S.items():
            triple(f'{name}.auc.{k}', T['auc'][k], auc_pairs(s, y), (lambda w, s=s: auc_pairs(s, y, w)) if name == 'roc' else None, sysn, tol=1.5e-3 if k.startswith('cv') else 6e-5)
        for k, t in T['diff'].items():
            a, b = k.split('__')
            triple(f'{name}.diff.{k}', t, auc_pairs(S[a], y) - auc_pairs(S[b], y), (lambda w, a=a, b=b: auc_pairs(S[a], y, w) - auc_pairs(S[b], y, w)) if name == 'roc' else None, sysn, tol=2.5e-3 if a.startswith('cv') else 1.2e-4)
    block('roc', RO, comps, True)
    block('roc.no_conflict', RO['sensitivity']['no_conflict'], [c for c in comps if not c['conflict']], False)
    block('roc.borg', RO['sensitivity']['borg_rows_only'], [c for c in comps if c['srcs'] == {'B'}], False)
    block('roc.machaka', RO['sensitivity']['machaka_rows_only'], [c for c in comps if c['srcs'] == {'M'}], False)
    near('roc.share_fully_covered', RO['share_fully_covered'], float(np.mean([c['v']['wNone'] < 1e-12 for c in comps])))
    # --- edge reference quantiles
    ER = X['edge_ref']
    for k, sel in (('ss_only', False), ('compound', True)):
        v = [c['v']['wInter'] for c in comps if c['comp'] == sel]
        if ER['n_' + k] != len(v): bad.append(f'edge_ref.n_{k}')
        for lv, q in zip(ER['levels'], ER[k]): near(f'edge_ref.{k}.{lv}', q, float(np.percentile(v, lv)))
    # --- Al line
    AL = X['al_line']; E = AL['system'].split('-'); S = Sys(E, X); oth = [e for e in E if e != 'Al']; first = None
    for pnt in AL['line']:
        x = pnt['al'] / 100; c = {'Al': x, **{e: (1 - x) / len(oth) for e in oth}}
        v = {k: float(a[0]) for k, a in S.cols([[c[e] for e in S.E]]).items()}
        for k in ('Omega', 'delta', 'VEC', 'wInter'): near(f'al_line {pnt["al"]} {k}', pnt[k], v[k])
        yz = v['Omega'] >= RULE['yz']['Omega_min'] and v['delta'] <= RULE['yz']['delta_max']; dil = v['cmax'] > THR + 1e-9
        if pnt['yz'] != yz or pnt['dilute'] != dil: bad.append(f'al_line {pnt["al"]}: rule / dilute flag')
        if not yz and not dil and first is None: first = pnt['al']
        ws = {pk(a, b): c[a] * c[b] * edge_vec(a, b)[0][3] for a, b in combinations(E, 2) if c[a] > 0 and c[b] > 0}; tot = sum(ws.values())
        if tot:
            near(f'al_line {pnt["al"]} al_edge_share', pnt['al_edge_share'], sum(w for k, w in ws.items() if 'Al' in k.split('-')) / tot)
            top = sorted(ws, key=lambda k: (-ws[k], k))[:2]
            if pnt['top'] != top: bad.append(f'al_line {pnt["al"]}: top edges {pnt["top"]} vs {top}')
            near(f'al_line {pnt["al"]} top_share', pnt['top_share'], sum(ws[k] for k in top) / tot)
    if [p['al'] for p in AL['line']] != list(range(0, 100, 5)): bad.append('al_line: grid')
    if AL['yz_first_fail_al'] != first: bad.append(f'al_line.yz_first_fail_al {AL["yz_first_fail_al"]} vs {first}')
    bins = {}
    for r in recs:
        if r['sys'] != AL['system']: continue
        al = dict(r['ck'])['Al'] / 1e4; b = min(int(al * 100 // 10) * 10, 90); d = bins.setdefault(f'{b}-{b + 10}', dict(n=0, compound=0)); d['n'] += 1; d['compound'] += int(r['comp'])
    if AL['measured_by_al_bin'] != dict(sorted(bins.items(), key=lambda kv: int(kv[0].split('-')[0]))): bad.append('al_line.measured_by_al_bin')
    return bad

# ======================================================================= B, C. the JS module against Python
REF = [('Co-Cr-Fe-Mn-Ni', 5), ('Mo-Nb-Ta-W', 5), ('Al-Co-Cr-Fe-Ni', 5)]
FULL = lambda n: dict(lo=[0] * n, hi=[100] * n)
DEF = dict(yz=True, vec='any', ranges={})

def pick_systems(X):
    """Extra systems found in the data: an unassessed edge, an element without CO2, a supply-mix element, no measured alloy."""
    els = sorted(e for e in MULTI['el'] if all(MULTI['el'][e][f] is not None for f in ('r', 'Tm', 'VEC', 'X')) and X['el'][e]['rho'] is not None)
    un = sorted(k for k in UN['pairs'] if all(e in els for e in k.split('-')))
    rnd = random.Random(5); out = []
    for k in rnd.sample(un, 40):
        a, b = k.split('-'); rest = [e for e in els if e not in (a, b)]
        E = sorted([a, b] + rnd.sample(rest, 2))
        if all(pk(p, q) in MULTI['dH'] for p, q in combinations(E, 2)): out.append(E)
        if len(out) == 2: break
    noco2 = [e for e in els if X['el'][e]['co2'] is None][:1]; mix = [e for e in els if X['el'][e]['co2'] and X['el'][e]['co2']['lca'] == 'supply_mix'][:2]
    out.append(sorted(noco2 + mix + ['Fe']))
    # an element with a missing radius, VEC, T_m or density: the columns that need it must come out as not computable
    gap = sorted(e for e in MULTI['el'] if any(MULTI['el'][e][f] is None for f in ('r', 'Tm', 'VEC')) or X['el'][e]['rho'] is None)
    for e in gap[:2]: out.append(sorted([e, 'Cu', 'Ti']))
    return out

def cost_systems(X):
    """Systems for the cost column, found in the data: two with an element that has no price, one fully priced one with the dearest and the cheapest element."""
    els = sorted(e for e in MULTI['el'] if all(MULTI['el'][e][f] is not None for f in ('r', 'Tm', 'VEC', 'X')) and X['el'][e]['rho'] is not None)
    un = [e for e in els if e not in PRICE]; pr = sorted((e for e in els if e in PRICE), key=lambda e: PRICE[e])
    assert len(un) >= 2 and len(pr) >= 6, (un, len(pr))
    return [sorted([un[0], 'Cu', 'Ni', 'Fe']), sorted([un[-1], 'Al', 'Ti']), sorted([pr[0], pr[-1], pr[len(pr) // 2], 'Ti'])]

def cmp_cols(tag, js, py, bad, names=None):
    for k in (names or py):
        a = np.array([np.nan if v is None else v for v in js[k]], float); b = np.asarray(py[k], float)
        if a.shape != b.shape: bad.append(f'{tag}.{k}: length'); continue
        if (np.isnan(a) != np.isnan(b)).any(): bad.append(f'{tag}.{k}: {int((np.isnan(a) != np.isnan(b)).sum())} points differ in computability'); continue
        m = ~np.isnan(a)
        if m.any() and not np.allclose(a[m], b[m], rtol=RTOL, atol=1e-11): bad.append(f'{tag}.{k}: max difference {np.abs(a[m] - b[m]).max():.3g} on {int((~np.isclose(a[m], b[m], rtol=RTOL, atol=1e-11)).sum())} points')

def check_js(X, module=None, data=None, quick=False):
    bad = []; rnd = random.Random(11)
    runs = [(s.split('-'), dict(step=st, **FULL(len(s.split('-')))), DEF, ['rho', 'Omega', -1, 1]) for s, st in REF]
    runs.append((REF[0][0].split('-'), dict(step=5, lo=[5] * 5, hi=[35] * 5), dict(yz=True, vec='fcc', ranges={'rho': [None, 8.0], 'co2': [None, None], 'dist': [0.05, None]}), ['VEC', 'dist', 1, -1]))
    runs.append((REF[2][0].split('-'), dict(step=4, lo=[0, 4, 4, 4, 4], hi=[48, 40, 40, 40, 40]), dict(yz=False, vec='bcc', ranges={'wInter': [None, 0.9], 'co2': [None, 12]}), ['wInter', 'Tm', -1, 1]))
    # an objective that is the same for every point (no intermetallic edge in Mo-Nb-Ta-W): the Pareto set must keep only the best of the other
    runs.append((REF[1][0].split('-'), dict(step=5, lo=[5] * 4, hi=[50] * 4), DEF, ['VEC', 'wInter', 1, -1]))
    extra = pick_systems(X)
    for E in extra:
        runs.append((E, dict(step=10, **FULL(len(E))), dict(yz=True, vec='any', ranges={'co2all': [None, rnd.choice([5, 20, 80])], 'wPred': [None, 0.5]}), ['co2all', 'wInter', -1, -1]))
    # cost column: as a range (a composition without a value is not assessable), and as a Pareto objective in both directions
    csys = cost_systems(X)
    med = lambda E: float(np.median([PRICE[e] for e in E if e in PRICE]))
    runs.append((csys[0], dict(step=10, **FULL(4)), dict(yz=False, vec='any', ranges={'cost': [None, med(csys[0])]}), ['cost', 'Tm', -1, 1]))
    runs.append((csys[1], dict(step=10, lo=[10] * 3, hi=[100] * 3), dict(yz=False, vec='any', ranges={'cost': [0, None]}), ['cost', 'rho', -1, -1]))
    runs.append((csys[2], dict(step=10, **FULL(4)), dict(yz=False, vec='any', ranges={'cost': [None, 2 * med(csys[2])]}), ['cost', 'Tm', 1, 1]))
    runs.append((REF[0][0].split('-'), dict(step=5, lo=[5] * 5, hi=[35] * 5), dict(yz=True, vec='any', ranges={'cost': [0.5 * med(REF[0][0].split('-')), 1.5 * med(REF[0][0].split('-'))]}), ['cost', 'Omega', -1, 1]))
    n_cost = 4
    if quick: runs = runs[:1] + runs[3:]
    calls = [dict(fn='run', args=list(r)) for r in runs]
    calls += [dict(fn='count', args=[5, [0] * 6, [100] * 6]), dict(fn='count', args=[2.5, [0, 10, 0, 5], [60, 40, 100, 35]]),
              dict(fn='slow', args=[['Al', 'Co', 'Cr', 'Cu', 'Fe', 'Ni'], dict(step=5, **FULL(6)), 0.05, None, None]),
              dict(fn='slow', args=[['Al', 'Co', 'Cr', 'Cu', 'Fe', 'Ni'], dict(step=5, **FULL(6)), 0.001, None, None]),
              dict(fn='slow', args=[['Al', 'Co', 'Cr', 'Fe'], dict(step=1, **FULL(4)), 0.0, None, CAP]),
              dict(fn='ternary', args=[REF[2][0].split('-'), [0, 2, 4], [0, 0.2, 0, 0.2, 0], 20]),
              dict(fn='explain', args=[REF[2][0].split('-'), [0.4, 0.15, 0.15, 0.15, 0.15]]), dict(fn='explain', args=[extra[0], [0.4, 0.3, 0.2, 0.1]]),
              dict(fn='measured', args=[REF[0][0].split('-')])]
    mixc = [(E, [list(map(float, c)) for c in rnd.sample([list(u / 10) for u in grid_units(10, [0] * len(E), [100] * len(E))[0]], 25)]) for E in csys + [REF[0][0].split('-'), REF[1][0].split('-')]]
    calls += [dict(fn='mix', args=[E, cs]) for E, cs in mixc]
    calls += [dict(fn='params', args=[v['comp']]) for v in MULTI['check'].values()]
    try: res = node(calls, module, data)
    except Exception as e: return [f'harness failed: {str(e)[:300]}'], {}
    for c, r in zip(calls, res):
        if 'err' in r: bad.append(f'{c["fn"]}: {r["err"][:200]}')
    if bad: return bad, {}
    info = {}
    for i, (E, opts, scr, par) in enumerate(runs):
        r = res[i]['ok']; S = Sys(E, X); tag = f'{i}:' + '-'.join(S.E) + f'@{opts["step"]}'
        U, tot = grid_units(opts['step'], opts['lo'], opts['hi'])
        if r['E'] != S.E or r['N'] != len(U) or r['tot'] != tot or r['step'] != opts['step']: bad.append(f'{tag}: grid size {r["N"]} vs {len(U)}'); continue
        if not np.array_equal(np.array(r['units']).reshape(-1, S.n), U): bad.append(f'{tag}: grid points differ'); continue
        py = S.cols(U / tot); cmp_cols(tag, r['cols'], py, bad)
        if set(r['cols']) != set(py): bad.append(f'{tag}: column names {sorted(set(r["cols"]) ^ set(py))}')
        st = status(py, scr)
        if not np.array_equal(st, np.array(r['st'])): bad.append(f'{tag}: screen status differs on {int((st != np.array(r["st"])).sum())} points')
        if r['counts'] != [int((st == k).sum()) for k in range(7)]: bad.append(f'{tag}: stage counts')
        pas = [int(q) for q in np.flatnonzero(st == 0)]
        if len(pas) <= 8000:
            pb = pareto_brute(py[par[0]], py[par[1]], par[2], par[3], pas)
            if pb != r['pareto']: bad.append(f'{tag}: Pareto set {len(r["pareto"])} vs brute force {len(pb)}')
        if len(r['meas']) != len(S.meas) or any(not np.allclose(a['c'], b['c']) or a['n'] != b['n'] for a, b in zip(r['meas'], S.meas)): bad.append(f'{tag}: measured compositions')
        info[tag] = dict(N=len(U), n_pass=len(pas), n_measured=len(S.meas), counts=r['counts'], n_pareto=len(r['pareto']))
        if i >= len(runs) - n_cost:                               # the cost runs must exercise what they are there for
            ci_ = i - (len(runs) - n_cost); nan = np.isnan(py['cost']); has = (U[:, [S.E.index(e) for e in S.E if e not in PRICE]] > 0).any(1) if any(e not in PRICE for e in S.E) else np.zeros(len(U), bool)
            if not np.array_equal(nan, has): bad.append(f'{tag}: cost is missing on {int(nan.sum())} points, an unpriced element is present on {int(has.sum())}')
            if ci_ in (0, 1) and not ((st[has] == 5).any() and np.isin(st[has], (1, 5)).all()): bad.append(f'{tag}: compositions with an unpriced element are not all "not assessable" under a cost range')
            if ci_ == 1 and (not has.all() or len(pas) or r['pareto']): bad.append(f'{tag}: every point holds the unpriced element, yet {len(pas)} pass and {len(r["pareto"])} are on the front')
            if ci_ in (0, 2, 3) and not ((st == 6).any() and len(pas) and r['pareto']): bad.append(f'{tag}: the cost range does not cut the grid ({int((st == 6).sum())} outside, {len(pas)} pass)')
            if ci_ == 2 and nan.any(): bad.append(f'{tag}: a fully priced system has points without a cost')
            info[tag].update(cost_missing=int(nan.sum()), cost_min=None if nan.all() else round(float(np.nanmin(py['cost'])), 4), cost_max=None if nan.all() else round(float(np.nanmax(py['cost'])), 4))
        # ---- C. acceptance
        if i < 3 and not quick or (quick and i == 0):
            eq = np.flatnonzero((U == U[:, :1]).all(1))
            if i in (0, 1):
                if len(eq) != 1 or st[eq[0]] != 0: bad.append(f'{tag}: the equiatomic alloy is not among the passes')
                elif py['dist'][eq[0]] > 1e-4: bad.append(f'{tag}: the equiatomic alloy has no measured alloy at distance 0 ({py["dist"][eq[0]]:.4f})')
                else: info[tag]['equiatomic'] = dict(status='pass', dist=round(float(py['dist'][eq[0]]), 6), Omega=round(float(py['Omega'][eq[0]]), 4), VEC=round(float(py['VEC'][eq[0]]), 4))
            if i == 2:   # Al-rich AlCoCrFeNi on the grid: share of the non-dilute points flagged, by Al content
                q90 = X['edge_ref']['ss_only'][X['edge_ref']['levels'].index(90)]; ia = S.E.index('Al'); tab = {}
                for a in sorted(set(U[:, ia])):
                    m = (U[:, ia] == a) & (st != 1) & (U > 0).all(1)
                    if m.any(): tab[int(round(100 * a / tot))] = dict(n=int(m.sum()), fails_rule=round(float((st[m] == 3).mean()), 4), edge_mark=round(float((py['wInter'][m] > q90 + 1e-9).mean()), 4), either=round(float(((st[m] == 3) | (py['wInter'][m] > q90 + 1e-9)).mean()), 4))
                info['al_grid'] = tab; ks = sorted(tab); rich = [k for k in ks if k >= 45]
                if not rich or any(tab[k]['either'] < 1 for k in rich): bad.append(f'Al-rich grid points (Al >= 45 at.%) not all flagged: {[(k, tab[k]["either"]) for k in rich]}')
                if any(tab[b]['edge_mark'] < tab[a]['edge_mark'] or tab[b]['fails_rule'] < tab[a]['fails_rule'] for a, b in zip(ks, ks[1:])): bad.append('Al grid: flagged share does not rise with Al')
                if tab[20]['fails_rule'] != 0: bad.append('Al grid: rule fails at 20 at.% Al')
    n0 = len(runs)
    if res[n0]['ok'] != 53130 or math.comb(25, 5) != 53130: bad.append(f'6 elements at 5 at.%: {res[n0]["ok"]} points')
    if res[n0 + 1]['ok'] != len(grid_units(2.5, [0, 10, 0, 5], [60, 40, 100, 35])[0]): bad.append('bounded count')
    s1, s2, s3 = (res[n0 + k]['ok'] for k in (2, 3, 4))
    # 0.05 ms per point: 53,130 points would take 2.7 s, so a coarser step whose predicted time fits 1 s must be chosen
    cnt = {s: math.comb(round(100 / s) + 5, 5) for s in (1, 2, 2.5, 4, 5, 10, 20, 25)}
    want = next(s for s in (5, 10, 20, 25) if cnt[s] * 0.05 <= 1000)
    if (s1['step'], s1['why'], s1['asked']) != (want, 'time', 5) or s1['N'] != cnt[want]: bad.append(f'slow device: step {s1}')
    if (s2['step'], s2['why']) != (5, None): bad.append(f'fast device: step {s2}')
    c4 = {s: math.comb(round(100 / s) + 3, 3) for s in cnt}; want3 = next(s for s in sorted(c4) if c4[s] <= CAP)   # 4 elements at 1 at.%: 176,851 points
    if c4[1] <= CAP or (s3['step'], s3['why'], s3['N']) != (want3, 'size', c4[want3]): bad.append(f'size cap: {s3}')
    # ternary section
    t = res[n0 + 5]['ok']; S = Sys(REF[2][0].split('-'), X); m = 20
    Fq = np.array([[(0.6 * (m - i - j) / m), 0.2, 0.6 * i / m, 0.2, 0.6 * j / m] for i in range(m + 1) for j in range(m + 1 - i)])
    if t['N'] != len(Fq) or abs(t['free'] - 0.6) > 1e-12 or not np.allclose(np.array(t['frac']).reshape(-1, 5), Fq, atol=1e-12): bad.append('ternary section: nodes')
    else: cmp_cols('ternary', t['cols'], S.cols(Fq), bad)
    # edge explanation
    for k, (E, c) in ((6, (REF[2][0].split('-'), [0.4, 0.15, 0.15, 0.15, 0.15])), (7, (extra[0], [0.4, 0.3, 0.2, 0.1]))):
        e = res[n0 + k]['ok']; S = Sys(E, X); py = S.cols([c]); sw = sum(c[i] * c[j] for i, j in S.pairs)
        for kk, name in enumerate(('wIso', 'wPart', 'wImm', 'wInter')):
            if abs(e['tot'][kk] - py[name][0]) > 1e-12: bad.append(f'explain {E}: total {name}')
            want = sorted([(-(c[i] * c[j] / sw) * S.S[p][kk], pk(S.E[i], S.E[j])) for p, (i, j) in enumerate(S.pairs) if S.kind[p] != 'none' and S.S[p][kk] > 0])
            if e['order'][kk] != [n for _, n in want]: bad.append(f'explain {E}: edge order for {name}')
        if abs(e['pred'] - py['wPred'][0]) > 1e-12 or abs(sum(x['w'] for x in e['edges']) - 1) > 1e-12: bad.append(f'explain {E}: predicted share / weights')
        if [x['kind'] for x in e['edges']] != S.kind: bad.append(f'explain {E}: edge kinds')
        if k == 7 and not any(x['kind'] == 'pred' for x in e['edges']): bad.append('explain: chosen system has no predicted edge')
    # Al-rich AlCoCrFeNi (acceptance, as stated): the intermetallic edge weight of the 40 at.% Al alloy lies above the 90th
    # percentile of the measured solid-solution-only compositions, most of it on Al edges
    e = res[n0 + 6]['ok']; q90 = X['edge_ref']['ss_only'][X['edge_ref']['levels'].index(90)]
    al = sum(x['contrib'][3] for x in e['edges'] if 'Al' in x['k'].split('-'))
    if not (e['tot'][3] > q90 and al / e['tot'][3] > 0.5): bad.append(f'Al-rich AlCoCrFeNi not flagged by the edge weight ({e["tot"][3]:.3f} vs q90 {q90})')
    info['al_rich'] = dict(wInter_at_Al40=round(e['tot'][3], 4), q90_ss_only=q90, al_edge_share=round(al / e['tot'][3], 4), top=e['order'][3][:2])
    mm = res[n0 + 8]['ok']; S = Sys(REF[0][0].split('-'), X)
    if mm['n'] != len(S.meas): bad.append('measured: count')
    else: cmp_cols('measured', mm['cols'], S.cols(S.MC), bad)
    # the designer's raw-material estimate (cost.js mixCost) and the explorer column give the same number; display values at two significant figures
    nmix = 0
    for k, (E, cs) in enumerate(mixc):
        mr = res[n0 + 9 + k]['ok']; S = Sys(E, X); py = S.cols(cs)['cost']
        if mr['fx'] != FXR: bad.append(f'mix {E}: exchange rate {mr["fx"]} vs {FXR}')
        for c, row, v in zip(cs, mr['rows'], py):
            nmix += 1; un = sorted(e for e, x in zip(S.E, c) if x > 0 and e not in PRICE)
            if row['unpriced'] != un or row['lower'] != bool(un): bad.append(f'mix {E} {c}: unpriced {row["unpriced"]} vs {un}'); continue
            if un:
                if row['col'] is not None or not math.isnan(v): bad.append(f'mix {E} {c}: a cost value ({row["col"]}) for a composition with an unpriced element')
                continue
            if row['col'] is None or abs(row['col'] - v) > 1e-9 * v or abs(row['raw'] - v) > 1e-9 * v: bad.append(f'mix {E} {c}: column {row["col"]}, mixCost {row["raw"]}, here {v}'); continue
            if row['usd'] not in (sig2(v), sig2(v * (1 + 1e-12)), sig2(v * (1 - 1e-12))) or row['inr'] not in (sig2(v * FXR), sig2(v * FXR * (1 + 1e-12)), sig2(v * FXR * (1 - 1e-12))): bad.append(f'mix {E} {c}: display {row["usd"]} USD {row["inr"]} INR vs {sig2(v)} {sig2(v * FXR)}')
    info['cost_mix'] = dict(compositions=nmix, systems=['-'.join(E) for E, _ in mixc])
    for (name, v), r in zip(MULTI['check'].items(), res[n0 + 9 + len(mixc):]):
        want = [v[k] for k in ('dS', 'dH', 'delta', 'Tm', 'Omega', 'VEC', 'dX')]
        if any((a is None) != (b is None) or (a is not None and abs(a - b) > 1e-9 * max(1, abs(b))) for a, b in zip(r['ok'], want)): bad.append(f'params {name}')
    return bad, info

def check_accept(X):
    """C, on the data file: where the rule and the edge weight flag Al_x(CoCrFeNi), and that Cantor's weight is not flagged."""
    bad = []; AL = X['al_line']; q90 = X['edge_ref']['ss_only'][X['edge_ref']['levels'].index(90)]
    line = {p['al']: p for p in AL['line']}
    if AL['yz_first_fail_al'] is None or AL['yz_first_fail_al'] > 100 * THR: bad.append('Al line: the Yang-Zhang rule never fails below the dilute threshold')
    w = [p['wInter'] for p in AL['line']]
    if any(b <= a for a, b in zip(w, w[1:])): bad.append('Al line: intermetallic edge weight does not rise with Al')
    first = next((p['al'] for p in AL['line'] if p['wInter'] > q90), None)
    if first is None or first > 100 * THR: bad.append('Al line: edge weight never above the q90 of solid-solution alloys')
    return bad, dict(yz_first_fail_al=AL['yz_first_fail_al'], edge_weight_above_q90_from_al=first, q90_ss_only=q90)

# ======================================================================= D. mutations
JS_MUT = [
    ('entropy sign', 'dS -= x * Math.log(x)', 'dS += x * Math.log(x)'),
    ('enthalpy factor', 'dH += 4 * ed.dH * w', 'dH += 2 * ed.dH * w'),
    ('delta: mean radius shifted', 'd2 += x * (1 - r[i] / rb) ** 2', 'd2 += x * (1 - r[i] / (rb * 1.01)) ** 2'),
    ('Omega without the kJ factor', 'tm * dS / Math.abs(dH * 1000)', 'tm * dS / Math.abs(dH * 100)'),
    ('density inverted', 'o.rho[q] = mass / vol', 'o.rho[q] = vol / mass'),
    ('CO2 weighted by atoms', 'const w = x * A[i] / mass', 'const w = x'),
    ('supply-mix values counted as primary', 'if (mix[i]) { mw += w; cm = NaN } else cm += w * co2[i]', 'if (mix[i]) { mw += w; cm += w * co2[i] } else cm += w * co2[i]'),
    ('predicted edges dropped from the class weights', "if (ed.kind === 'none') wN += w", "if (ed.kind !== 'assessed') wN += w"),
    ('intermetallic weight reads the immiscible label', 'wI += w * ed.s[3]', 'wI += w * ed.s[2]'),
    ('edge weights not normalised', 'o.wInter[q] = wI / sw', 'o.wInter[q] = wI'),
    ('distance not halved', '      dist /= 2\n', ''),
    ('nearest alloy: last tie wins', 'if (d < dist) { dist = d; near = a }', 'if (d <= dist) { dist = d; near = a }'),
    ('grid drops the upper bound', 'z = Math.min(b.hi[i], left - minR[i + 1])', 'z = Math.min(b.tot, left - minR[i + 1])'),
    ('grid count ignores the lower bound', 'for (let u = b.lo[i]; u <= b.hi[i] && s + u <= b.tot; u++)', 'for (let u = 0; u <= b.hi[i] && s + u <= b.tot; u++)'),
    ('dilute guard removed', 'if (cols.cmax[q] > ctx.dilute + EPS) s = 1', 'if (cols.cmax[q] > 2) s = 1'),
    ('Yang-Zhang: delta limit ignored', 'cols.Omega[q] >= ctx.yz.Omega_min && cols.delta[q] <= ctx.yz.delta_max', 'cols.Omega[q] >= ctx.yz.Omega_min'),
    ('VEC band: boundary moved', 'v >= guo.fcc_min ?', 'v > guo.fcc_min ?'),
    ('not-assessable values pass a range', "if (Number.isNaN(cols[k][q])) { s = 5; break }", "if (Number.isNaN(cols[k][q])) { continue }"),
    ('range maximum ignored', '(b != null && v > b)', '(b != null && v > b + 1e9)'),
    ('Pareto keeps dominated ties', 'if (top > best) {', 'if (top >= best) {'),
    ('Pareto direction of y ignored', 'top = dy * ys[P[i]]', 'top = ys[P[i]]'),
    ('fallback never coarsens', 'if (perPoint * g.N <= budget || !coarser(step)) break', 'if (true) break'),
    ('size cap removed', 'while (N > maxPoints && coarser(step))', 'while (false && coarser(step))'),
    ('ternary section: fixed share not subtracted', 'const free = 1 - fixed.reduce(', 'const free = 1 - 0 * fixed.reduce('),
    ('edge list sorted the wrong way', 'q.contrib[k] - p.contrib[k]', 'p.contrib[k] - q.contrib[k]'),
    ('VEC of a missing element read as 0', "const num = v => (v == null ? NaN : v)", "const num = v => (v == null ? 0 : v)"),
    ('cost weighted by atoms', 'cst += w * price[i]', 'cst += x * price[i]'),
    ('cost: an element without a price counted as free', 'cst += w * price[i]', 'cst += w * (price[i] || 0)'),
    ('cost: lower bound served as a value', 'o.cost[q] = cst', 'o.cost[q] = Number.isNaN(cst) ? 1 : cst'),
    ('cost from the rounded price', 'num(D.cost?.elements?.[e]?.usd_kg_raw)', 'num(D.cost?.elements?.[e]?.usd_kg)'),
    ('cost in rupees', 'num(D.cost?.elements?.[e]?.usd_kg_raw)', 'num(D.cost?.elements?.[e]?.inr_kg)'),
    ('cost not normalised by mass', 'o.cost[q] = cst', 'o.cost[q] = cst * mass'),
    ('cost reads the CO2 values', 'cst += w * price[i]', 'cst += w * co2[i]'),
    ('exchange rate: latest observation instead of the yearly mean', 'num(D.cost?.meta?.fx?.mean)', 'num(D.cost?.meta?.fx?.latest)'),
    ('Pareto direction of x ignored', 'P.sort((a, b) => dx * (xs[b] - xs[a])', 'P.sort((a, b) => (xs[b] - xs[a])'),
]
def cost_mut(X):
    """changed copies of cost.json: the page reads the file, so the comparison with this script (which reads the served file) must fail"""
    def m(f): Y = copy.deepcopy(COST); f(Y); return Y
    yield 'cost.json: price of Ni', m(lambda Y: Y['elements']['Ni'].__setitem__('usd_kg_raw', Y['elements']['Ni']['usd_kg_raw'] * 1.03))
    yield 'cost.json: iron at the carbon steel product price', m(lambda Y: Y['elements']['Fe'].__setitem__('usd_kg_raw', Y['meta']['products']['carbon_steel']['usd_kg_raw']))
    yield 'cost.json: an unpriced element given a price', m(lambda Y: Y['elements'].__setitem__(next(e for e in cost_systems(X)[0] if e not in PRICE), copy.deepcopy(Y['elements']['Cu'])))
    yield 'cost.json: price of Ti removed', m(lambda Y: Y['elements'].pop('Ti'))
    yield 'cost.json: exchange rate', m(lambda Y: Y['meta']['fx'].__setitem__('mean', round(Y['meta']['fx']['mean'] + 1, 2)))

def data_mut(X):
    def m(f): Y = copy.deepcopy(X); f(Y); return Y
    def s(path, fn):
        def f(Y):
            o = Y
            for k in path[:-1]: o = o[k]
            o[path[-1]] = fn(o[path[-1]])
        return f
    yield 'density of Fe', m(s(['el', 'Fe', 'rho'], lambda v: v * 1.02))
    yield 'atomic weight of Al', m(s(['el', 'Al', 'A'], lambda v: v + 0.5))
    yield 'Ni CO2 marked primary', m(s(['el', 'Ni', 'co2', 'lca'], lambda v: 'primary'))
    yield 'Co CO2 value', m(s(['el', 'Co', 'co2', 'v'], lambda v: v + 0.3))
    yield 'Yang-Zhang precision (rows)', m(s(['hits', 'rows', 'precision', 0], lambda v: round(v + 0.01, 4)))
    yield 'Yang-Zhang false positives (distinct)', m(s(['hits', 'distinct', 'fp'], lambda v: v - 3))
    yield 'Guo accuracy', m(s(['hits', 'rows', 'guo', 'accuracy', 0], lambda v: round(v + 0.004, 4)))
    yield 'Guo confusion table', m(s(['hits', 'rows', 'guo', 'table', 'FCC', 'FCC'], lambda v: v + 1))
    yield 'edge-weight AUC', m(s(['roc', 'auc', 'wInter', 0], lambda v: round(v + 0.03, 4)))
    yield 'Omega AUC', m(s(['roc', 'auc', 'Omega_neg', 0], lambda v: round(v - 0.002, 4)))
    yield 'model AUC (edges)', m(s(['roc', 'auc', 'cv_edge', 0], lambda v: round(v + 0.05, 4)))
    yield 'paired difference', m(s(['roc', 'diff', 'cv_both__cv_classic', 0], lambda v: round(v + 0.02, 4)))
    yield 'number of compositions', m(s(['roc', 'n'], lambda v: v + 1))
    yield 'excluded rows', m(s(['meta', 'excluded', 'dilute'], lambda v: v + 1))
    yield 'cmax quantile', m(s(['meta', 'cmax', 'q'], lambda v: v + 0.05))
    yield 'edge reference quantile', m(s(['edge_ref', 'ss_only', 4], lambda v: round(v + 0.01, 4)))
    yield 'Al line Omega', m(s(['al_line', 'line', 8, 'Omega'], lambda v: v + 0.01))
    yield 'Al line first failure', m(s(['al_line', 'yz_first_fail_al'], lambda v: v - 5))
    yield 'sensitivity AUC', m(s(['roc', 'sensitivity', 'borg_rows_only', 'auc', 'delta', 0], lambda v: round(v + 0.004, 4)))
CI_MUT = [('interval of the Yang-Zhang precision', ['hits', 'rows', 'precision', 1], 0.05), ('interval of the edge-weight AUC', ['roc', 'auc', 'wInter', 2], -0.04),
          ('interval of a paired difference', ['roc', 'diff', 'wInter__Omega_neg', 2], -0.03)]

if __name__ == '__main__':
    X = J('explore'); bad = check_data(X)
    print(f'A. explore.json: {len(bad)} problems'); [print('   ', b) for b in bad[:20]]
    b2, info = check_js(X); bad += b2
    print(f'B. explore.js against Python: {len(b2)} problems'); [print('   ', b) for b in b2[:20]]
    for k, v in info.items(): print('   ', k, v)
    b3, acc = check_accept(X); bad += b3
    print(f'C. acceptance: {len(b3)} problems', acc); [print('   ', b) for b in b3]
    out = dict(status='PASS' if not bad else 'FAIL', mismatches=len(bad), date=datetime.date.today().isoformat(), grids={k: v for k, v in info.items() if k not in ('al_rich', 'al_grid', 'cost_mix')}, cost_mix=info.get('cost_mix'), al_rich={**info.get('al_rich', {}), **acc}, al_grid=info.get('al_grid'))
    if '--mutate' in sys.argv and not bad:
        src = LIB.read_text(); caught = 0; tmp = Path(tempfile.mkdtemp(dir=LIB.parent, prefix='.mut_'))
        try:
            for name, a, b in JS_MUT:
                if src.count(a) != 1: bad.append(f'mutation "{name}": target text found {src.count(a)} times'); continue
                (tmp / 'explore.js').write_text(src.replace(a, b))
                mb, _ = check_js(X, module=tmp / 'explore.js', quick=True)
                if mb: caught += 1
                else: bad.append(f'mutation not caught: {name}')
                print(f'   js  {"caught" if mb else "MISSED"}: {name}' + (f'  [{mb[0][:90]}]' if mb else ''))
        finally: shutil.rmtree(tmp)
        nd = 0; cd = 0
        for name, Y in data_mut(X):
            nd += 1; mb = check_data(Y, full=False)
            if not mb:   # values the browser reads: the JS comparison must see them
                dd = Path(tempfile.mkdtemp(prefix='explore_mut_'))
                try:
                    for f in ('multi', 'pairs', 'unassessed', 'mpea', 'alloyrecs', 'cost', 'elements'): (dd / f'{f}.json').symlink_to(DATA / f'{f}.json')
                    json.dump(Y, open(dd / 'explore.json', 'w')); mb, _ = check_js(X, data=dd, quick=True)
                finally: shutil.rmtree(dd)
            cd += bool(mb)
            if not mb: bad.append(f'data mutation not caught: {name}')
            print(f'   data {"caught" if mb else "MISSED"}: {name}' + (f'  [{mb[0][:90]}]' if mb else ''))
        for name, Y in cost_mut(X):
            nd += 1; dd = Path(tempfile.mkdtemp(prefix='explore_mut_'))
            try:
                for f in ('multi', 'pairs', 'unassessed', 'mpea', 'alloyrecs', 'explore', 'elements'): (dd / f'{f}.json').symlink_to(DATA / f'{f}.json')
                json.dump(Y, open(dd / 'cost.json', 'w')); mb, _ = check_js(X, data=dd, quick=True)
            finally: shutil.rmtree(dd)
            cd += bool(mb)
            if not mb: bad.append(f'data mutation not caught: {name}')
            print(f'   data {"caught" if mb else "MISSED"}: {name}' + (f'  [{mb[0][:90]}]' if mb else ''))
        for name, path, d in CI_MUT:
            Y = copy.deepcopy(X); o = Y
            for k in path[:-1]: o = o[k]
            o[path[-1]] = round(o[path[-1]] + d, 4); nd += 1
            mb = [b for b in check_data(Y) if 'interval' in b]; cd += bool(mb)
            if not mb: bad.append(f'data mutation not caught: {name}')
            print(f'   data {"caught" if mb else "MISSED"}: {name}' + (f'  [{mb[0][:90]}]' if mb else ''))
        out.update(js_mutations=len(JS_MUT), js_caught=caught, data_mutations=nd, data_caught=cd, status='PASS' if not bad else 'FAIL', mismatches=len(bad))
    if '--mutate' in sys.argv or bad: json.dump(out, open(DATA / 'explore_verify.json', 'w'), indent=1)
    print(('PASS' if not bad else 'FAIL') + f': explore.json and explore.js, {len(bad)} problems' + (f"; mutations caught {out.get('js_caught')}/{out.get('js_mutations')} (js), {out.get('data_caught')}/{out.get('data_mutations')} (data)" if 'js_caught' in out else ''))
    [print('  ', b) for b in bad[:30]]
    sys.exit(1 if bad else 0)
