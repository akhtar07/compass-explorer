#!/usr/bin/env python3
"""Independent verification of src/lib/thread.js (design thread: "what to verify" list, solute-finder counts, the
allotrope caveat, the window at the brief's setting, the alloy compare).

thread.js adds no data file: it derives everything in the browser from files that already have a builder and a verifier.
So this verifier checks the derivation. Everything below is written from the definitions in docs (window semantics:
build_solubility.py header; trigger list: design_research/VISION_PLAN.md F4), in Python, from the served JSON, and is
compared with the JavaScript through scripts/thread_harness.mjs:

A. Constructed briefs, each built to fire one named trigger (found by searching the data, not typed), plus the plan's
   acceptance cases (CoCrFeMnNi: no unassessed edge, a Sketch item; an unassessed edge is listed first).
B. Seeded random briefs: the set of items (id, object), their priority order class, grade and every quoted number must agree.
C. Condition counts for every base, the allotrope flag for every side, the window state on random settings, and the
   alloy-compare summary of random compositions.
   Service temperature: the homologous temperature against the lowest binary solidus of the set windows (read from
   freezing.json by the independent Python of verify_freezing.py), its flag and its grade; the freezing-range item.
D. Mutation test (--mutate): each listed perturbation of thread.js must make A, B or C fail.

Run: CUDA_VISIBLE_DEVICES="" python scripts/verify_thread.py [--mutate]
"""
import json, math, random, re, shutil, subprocess, sys, tempfile, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / 'src/lib'; HARN = ROOT / 'scripts/thread_harness.mjs'; DATA = ROOT / 'public/data'
J = lambda n: json.load(open(DATA / f'{n}.json'))
PAIRS = {p['pair']: p for p in J('pairs')}; UN = J('unassessed'); SOL = J('solubility'); WIN = J('windows'); EL = J('elements')
RECS = J('alloyrecs'); MPEA = J('mpea'); ENG = J('engmat'); MACH = J('machine'); MCV = J('mcvalid')
MAT = {m['id']: m for m in ENG['materials']}
FZ = J('freezing')
sys.path.insert(0, str(ROOT))
import verify_freezing as VF   # the independent Python reading of freezing.json (liquidus, solidus, numerical Scheil, rank)
SOLID = 'vtglu'
FAM_BASE = {'steel': 'Fe', 'al': 'Al', 'ti': 'Ti', 'ni': 'Ni', 'mg': 'Mg', 'cu': 'Cu'}
# brittle families: read from the family table of src/lib/design.js (the only place the flag lives)
BRITTLE = re.findall(r"\{ id: '(\w+)'[^}]*brittle: true", (LIB / 'design.js').read_text())
assert BRITTLE, 'no brittle family found in design.js'

def node(calls, module=None):
    r = subprocess.run(['node', str(HARN), str(module or LIB / 'thread.js'), str(DATA)], input=json.dumps(calls), capture_output=True, text=True, timeout=600)
    if r.returncode: raise RuntimeError(r.stderr[:800])
    return json.loads(r.stdout)

# ======================================================================= Python re-implementation
def key(a, b): return '-'.join(sorted([a, b]))
def side_of(base, sol):
    k = key(base, sol)
    if k not in WIN['sys'] or k not in SOL['sys']: return None
    sd = 'A' if k.split('-')[0] == base else 'B'; ot = 'B' if sd == 'A' else 'A'
    S = SOL['sys'][k]; W = WIN['sys'][k]; n = len(S['T'])
    ph = [None] * n; kd = [None] * n; pt = [None] * n; ty = [None] * n
    for i0, i1, a, kk, p, t in S['seg' + sd]:
        for i in range(i0, i1 + 1): ph[i], kd[i], pt[i], ty[i] = a, kk, p, t
    return dict(T=S['T'], s=S['s' + sd], ph=ph, kd=kd, pt=pt, ty=ty, xp=W[sd]['xp'], w=W[sd], other=W[ot], n=n)
def row_at(T, Tq):
    i = -1
    for j, t in enumerate(T):
        if t <= Tq: i = j
    return i
def limit_at(v, Tq):
    T = v['T']
    if Tq < T[0] or Tq > T[-1]: return None
    i = row_at(T, Tq)
    if (i + 1 < v['n'] and v['kd'][i] is not None and v['kd'][i] in SOLID and v['ph'][i] == v['ph'][i + 1] and v['kd'][i] == v['kd'][i + 1]
            and v['pt'][i] == v['pt'][i + 1] and v['xp'][i] is not None and v['xp'][i + 1] is not None):
        w = (Tq - T[i]) / (T[i + 1] - T[i])
        return dict(ph=v['ph'][i], kind=v['kd'][i], s=v['s'][i] + w * (v['s'][i + 1] - v['s'][i]), partner=v['pt'][i], xp=v['xp'][i] + w * (v['xp'][i + 1] - v['xp'][i]), i=i)
    return dict(ph=v['ph'][i], kind=v['kd'][i], s=v['s'][i], partner=v['pt'][i], xp=v['xp'][i], i=i)
def run_at(v, Tq):
    i = row_at(v['T'], Tq)
    if i < 0 or v['ph'][i] is None: return None
    a = b = i
    while a - 1 >= 0 and v['ph'][a - 1] == v['ph'][i]: a -= 1
    while b + 1 < v['n'] and v['ph'][b + 1] == v['ph'][i]: b += 1
    return a, b, v['ph'][i]
def intervals(v, i0, i1, c0):
    T, s, kd, n = v['T'], v['s'], v['kd'], v['n']
    inside = lambda i: kd[i] == 'c' or (kd[i] in SOLID and s[i] >= c0)
    def outside(i):
        if i < 0: return 'floor'
        if i >= n: return 'top'
        return kd[i] if kd[i] in ('m', 'x') else 'ph'
    def cross(a, b):   # temperature at which the boundary passes c0 between rows a (inside) and b (outside)
        if kd[a] in SOLID and kd[b] is not None and kd[b] in SOLID and s[a] != s[b]: return T[a] + (c0 - s[a]) / (s[b] - s[a]) * (T[b] - T[a])
        return T[a]
    out = []; i = i0
    while i <= i1:
        if not inside(i): i += 1; continue
        j = i
        while j + 1 <= i1 and inside(j + 1): j += 1
        lo = (T[i], outside(i - 1)) if i == i0 else (cross(i, i - 1), kd[i - 1])
        hi = (T[j], outside(j + 1)) if j == i1 else (cross(j, j + 1), kd[j + 1])
        out.append([lo[0], hi[0], lo[1], hi[1]]); i = j + 1
    return out
def state_at(v, c0, Ta):
    L = limit_at(v, Ta)
    if L is None: return dict(state='outside the grid', f=None, s=None, partner=None)
    d = dict(f=None, s=L['s'], partner=L['partner'], kind=L['kind'])
    if L['kind'] == 'm': d['state'] = 'no solid terminal phase'
    elif L['kind'] == 'c': d['state'] = 'single phase'
    elif L['kind'] == 'x': d['state'] = 'unresolved'
    elif c0 <= L['s']: d['state'] = 'single phase'
    elif L['kind'] == 'u' or L['xp'] is None: d['state'] = 'beyond the single-phase field'
    elif c0 >= L['xp']: d['state'] = 'beyond the first two-phase field'
    else: d['state'] = 'two phase'; d['f'] = (c0 - L['s']) / (L['xp'] - L['s'])
    return d
def win_at(base, sol, w):
    v = side_of(base, sol)
    if v is None: return None
    r = v['w'].get('ref'); top = max([0] + [x for x in v['s'] if x is not None])
    if w: c0, Ta = w
    else:
        c0 = r['c_half'] if r and r.get('c_half') is not None else (float(f'{min(top, 0.5) / 2:.4f}') if top > 0 else 0.05)
        Ta = min(max(v['w']['Tref'], v['T'][0]), v['T'][-1])
    run = run_at(v, Ta); iv = intervals(v, run[0], run[1], c0) if run else []
    return dict(v=v, c0=c0, Ta=Ta, set=bool(w), run=run, iv=iv, st=state_at(v, c0, Ta), L=limit_at(v, Ta), step=(v['T'][-1] - v['T'][0]) / (v['n'] - 1))
def conds(w):
    r = w.get('ref')
    if not r: return None
    a = r['kind'] == 'v'; b = a and r.get('drop') is not None and r['drop'] > 0
    c = b and bool(r.get('win')) and r['win'][2] == 'v' and r['win'][1] - r['win'][0] > 0
    return [a, b, c]
def cond_counts(base):
    out = dict(n=0, noref=0, solvus=0, falls=0, window=0)
    for k, W in WIN['sys'].items():
        A, B = k.split('-')
        if base not in (A, B): continue
        out['n'] += 1; c = conds(W['A' if A == base else 'B'])
        if c is None: out['noref'] += 1; continue
        for name, ok in zip(('solvus', 'falls', 'window'), c): out[name] += bool(ok)
    return out
def allo(base, sol):
    k = key(base, sol)
    if k not in WIN['sys']: return None
    sd = 'A' if k.split('-')[0] == base else 'B'; me = WIN['sys'][k][sd]; ot = WIN['sys'][k]['B' if sd == 'A' else 'A']; r = me.get('ref')
    if not r or r['kind'] != 'v' or not r.get('partner'): return None
    names = {p['ph'] for p in ot['phases']}
    continuous = any(p['ph'] == r['ph'] and p.get('cont') for p in me['phases'])
    if continuous and r['ph'] in names and r['partner'] in names and r['partner'] != r['ph']: return dict(ph=r['ph'], partner=r['partner'])
    return None
def edge(a, b):
    k = key(a, b)
    if k in PAIRS:
        p = PAIRS[k]; t = sorted(p['truth'])
        alt = [n for n in ('thr1', 'thr5', 'thr10', 'halfTm') if (p.get('labels_alt') or {}).get(n) is not None and sorted(p['labels_alt'][n]) != t]
        return dict(k=k, kind='assessed', p=p, alt=alt, differs=p.get('in_learning') is not False and p.get('pred') is not None and sorted(p['pred']) != t)
    if k in UN['pairs']:
        st = UN['pairs'][k]['MAGh']['set']; return dict(k=k, kind='pred', set=st, undecided=1 not in st)
    return dict(k=k, kind='none')
def edges(els): return [edge(els[i], els[j]) for i in range(len(els)) for j in range(i + 1, len(els))]
def cdist(a, b): return sum(abs(a.get(e, 0) - b.get(e, 0)) for e in set(a) | set(b)) / 2
def scan(rows, c):
    es = sorted(c); n = 0; best = None
    for r in rows:
        if sorted(r['c']) == es: n += 1
        d = cdist(r['c'], c)
        if best is None or d < best: best = d
    return n, best
def comp_of(b):
    base = b.get('base'); sols = [s for s in b.get('sol') or [] if s != base]
    if not base or not sols: return None
    c = {}
    for s in sols:
        w = win_at(base, s, (b.get('win') or {}).get(s))
        x = w['c0'] if w else ((b.get('win') or {}).get(s) or [None])[0]
        if x is None: return None
        c[s] = x
    if not sum(c.values()) < 1: return None
    return {base: 1 - sum(c.values()), **c}
def fat_kind(m):
    if m['family'] in ('ceramic', 'polymer', 'wood'): return 'none'
    if m['id'] in MACH['by_id']: return 'sn'
    return 'steel' if m['family'] == 'steel' and m['props'].get('uts') else 'none'

def solidus_of(b):
    """lowest binary solidus among the solutes with a set window: (Ts, solute, read, unread)"""
    base = b.get('base'); Ts = by = None; read = []; unread = []
    for s in ([x for x in b.get('sol') or [] if x != base] if base else []):
        w = (b.get('win') or {}).get(s); k = key(base, s)
        if not w or k not in PAIRS: continue
        e = VF.py_at(VF.side_of(FZ, k, base), w[0]) if k in FZ['sys'] else {'status': 'none'}
        t = e['TS'][0] if e['status'] == 'ok' else None
        if t is None: unread.append(s); continue
        read.append(s)
        if Ts is None or t < Ts: Ts, by = t, s
    return Ts, by, read, unread
def hom_of(b):
    ts = b.get('ts')
    if ts is None or ts == '': return None
    Ts, by, read, unread = solidus_of(b); base = b.get('base'); line = FZ['meta']['hom_flag']
    if Ts is not None:
        h = (float(ts) + 273.15) / Ts
        return dict(hom=h, ref='solidus', T=Ts, flag=h > line, by=by, read=read, unread=unread)
    Tm = EL.get(base, {}).get('MAGPIE_MeltingT') if base else None
    return dict(hom=(float(ts) + 273.15) / Tm, ref='base', T=Tm, flag=None, by=None, read=read, unread=unread) if Tm else dict(hom=None, ref=None, T=None, flag=None, by=None, read=read, unread=unread)

def items(b):
    """expected items as {(id, key): (pri, grade, num)}"""
    out = {}
    def add(i, k, pri, grade, num=None): out[(i, k)] = (pri, grade, num or {})
    base = b.get('base'); sols = [s for s in b.get('sol') or [] if s != base]; els = [base] + sols if base else []
    m = MAT.get(b.get('m')) if b.get('m') else None
    if not b.get('part'): add('no-need', '', 3, 'na')
    if m:
        if base and FAM_BASE.get(m['family']) != base: add('need-other-family', m['id'], 2, 'estimate')
        sy = m['props'].get('sy')
        if sy: add('need-strength-basis', f"{m['id']}|{sy['basis']}", 2, 'estimate' if sy['basis'] == 'estimate' else 'measured')
        if m['family'] in BRITTLE: add('need-brittle', m['id'], 1, 'estimate')
        if b.get('el') and b.get('mode') and b['mode'] != 'static':
            fk = fat_kind(m)
            if fk == 'sn': add('need-fatigue-mean', f"{m['id']}|{MACH['by_id'][m['id']][0]}", 2, 'measured')
            elif fk == 'steel': add('need-fatigue-estimate', m['id'], 1, 'estimate')
            else: add('need-fatigue-none', m['id'], 0, 'na')
        co2 = m['props'].get('co2')
        if co2 and co2.get('lca') == 'supply_mix': add('need-co2-mix', m['id'], 3, 'estimate', {'co2': co2['v']})
        elif co2 and co2.get('basis') == 'estimate': add('need-co2-estimate', m['id'], 3, 'estimate', {'co2': co2['v']})
    H = hom_of(b)
    if H:
        if H['ref'] == 'solidus': add('service-temp', base, 0 if H['flag'] else 1, 'sketch' if len(sols) > 1 else 'assessed', {'hom': H['hom'], 'Ts': H['T'], 'flag': H['flag']})
        else: add('service-temp', base or '', 1, 'na', {} if H['hom'] is None else {'hom': H['hom']})
    if b.get('env'): add('service-env', '', 1, 'na')
    if b.get('proc'): add('service-process', '', 2, 'na')
    if base and b.get('proc') in ('cast', 'additive'):
        for s in sols:
            k = key(base, s); w = (b.get('win') or {}).get(s)
            if not w or k not in PAIRS or k not in FZ['sys']: continue
            br = VF.side_of(FZ, k, base); e = VF.py_at(br, w[0])
            if e['status'] != 'ok': continue
            sc = VF.py_scheil(br, w[0]); R = VF.py_rank(FZ, base, w[0])
            add('freeze-range', k, 2, 'estimate', {'eq0': e['eq'][0], 'eq1': e['eq'][1], 'sch0': sc['range'][0], 'sch1': sc['range'][1], 'pos': next(r[2] for r in R['rows'] if r[0] == s), 'n': R['n']})
    if base == 'Fe': add('base-steel', 'Fe', 1, 'assessed')
    for s in sols:
        if not EL.get(s, {}).get('has_data'): add('sol-nodata', s, 0, 'na')
    for e in edges([x for x in els if EL.get(x, {}).get('has_data')]):
        if e['kind'] == 'pred': add('edge-undecided' if e['undecided'] else 'edge-unassessed', e['k'], 0 if e['undecided'] else 1, 'predicted', {'set': e['set'], 'alpha': UN['meta']['alpha']})
        elif e['kind'] == 'none': add('edge-nodata', e['k'], 0, 'na')
        else:
            if e['alt']: add('edge-convention', e['k'], 2, 'assessed', {'alt': e['alt']})
            if e['differs']: add('edge-model-differs', e['k'], 2, 'predicted')
    for s in (sols if base else []):
        k = key(base, s)
        if k not in PAIRS: continue
        w = win_at(base, s, (b.get('win') or {}).get(s))
        if w is None: add('win-none', k, 1, 'assessed'); continue
        r = w['v']['w'].get('ref')
        if not w['set']: add('win-default', k, 3, 'assessed', {'c0': w['c0'], 'Ta': w['Ta']})
        if allo(base, s): add('win-allotrope', k, 1, 'assessed')
        if r and r['kind'] == 'v' and r.get('cmax'): add('win-grid-max', k, 3, 'assessed', {'cmax': r['cmax'][0], 'T': r['cmax'][1]})
        nar = [a for a in w['iv'] if a[2] in ('v', 't', 'g', 'u') and a[3] == 'l' and a[1] - a[0] < 2 * w['step']]
        if nar: add('win-narrow', k, 0, 'assessed', {'lo': nar[0][0], 'hi': nar[0][1]})
        if w['run'] and not w['iv']: add('win-never', k, 1, 'assessed', {'c0': w['c0']})
        if w['L'] and w['L']['kind'] in ('u', 'x'): add('win-unresolved', k, 1, 'assessed', {'Ta': w['Ta']})
        if any(p.get('solo') for p in w['v']['w']['phases']): add('win-solo', k, 2, 'assessed')
        if w['st']['state'] == 'two phase': add('win-two-phase', k, 1, 'assessed', {'f': w['st']['f'], 's': w['st']['s']})
        elif w['st']['state'].startswith('beyond'): add('win-beyond', k, 1, 'assessed', {'c0': w['c0']})
    if len(els) >= 3:
        A = MCV['preregistered']['all']; add('multi-sketch', '-'.join(sorted(els)), 1, 'sketch', {'exact': A['exact'], 'majority': MCV['preregistered']['baselines']['majority_exact'], 'n': A['n']})
    c = comp_of(b)
    if c:
        top = max(c, key=lambda e: c[e]); thr = RECS['meta']['dilute']['threshold']
        add('rules-dilute' if c[top] > thr else 'rules-mpea', top, 3 if c[top] > thr else 2, 'rule', {'top': c[top], 'threshold': thr})
        n1, d1 = scan(MPEA['rows'], c); n2, d2 = scan(RECS['rows'], c)
        if not n1 and not n2: add('no-precedent', '-'.join(sorted(c)), 2, 'measured', {'d_conv': d2, 'd_mpea': d1})
    return out
def cand(comp):
    E = [e for e in comp if comp[e] > 0]; tot = sum(comp[e] for e in E); c = {e: comp[e] / tot for e in E}
    order = sorted(E, key=lambda e: (-c[e], e)); top = order[0]; dil = c[top] > RECS['meta']['dilute']['threshold']
    es = edges(sorted(E)); n1, d1 = scan(MPEA['rows'], c); n2, d2 = scan(RECS['rows'], c)
    wins = None
    if dil:
        wins = []
        for s in order[1:]:
            v = side_of(top, s) if key(top, s) in PAIRS else None
            if v is None: wins.append(dict(s=s, state=None, f=None, allo=False)); continue
            st = state_at(v, c[s], min(max(v['w']['Tref'], v['T'][0]), v['T'][-1]))
            wins.append(dict(s=s, state=st['state'], f=st['f'], allo=bool(allo(top, s))))
    return dict(top=top, dilute=dil, c=c, nAssessed=sum(e['kind'] == 'assessed' for e in es), nPred=sum(e['kind'] == 'pred' for e in es), nNone=sum(e['kind'] == 'none' for e in es),
                nInter=sum(e['kind'] == 'assessed' and 'intermetallic' in e['p']['truth'] for e in es), mpea=dict(n=n1, d=d1), conv=dict(n=n2, d=d2), wins=wins)

# ======================================================================= comparison
def close(a, b, tol=1e-9):
    if a is None or b is None: return a is None and b is None
    if isinstance(a, bool) or isinstance(b, bool): return bool(a) == bool(b)
    if isinstance(a, (int, float)) and isinstance(b, (int, float)): return abs(a - b) <= tol * max(1, abs(a), abs(b))
    if isinstance(a, dict) and isinstance(b, dict): return set(a) == set(b) and all(close(a[k], b[k], tol) for k in a)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)): return len(a) == len(b) and all(close(x, y, tol) for x, y in zip(a, b))
    return a == b

SYMS = sorted(e for e, d in EL.items() if d.get('has_data'))
def build_cases():
    rnd = random.Random(20261229); mids = sorted(MAT)
    briefs = []; names = []
    def B(name, **kw): names.append(name); briefs.append(dict(v=1, **kw))
    # ---- A. constructed: one trigger each, found by searching the data
    shaft = dict(el='shaft', part='Shaft')
    B('empty thread')
    B('part only', **shaft, mode='static')
    un2 = next(k for k, u in sorted(UN['pairs'].items()) if 1 not in u['MAGh']['set'] and all(EL.get(e, {}).get('has_data') for e in k.split('-')))
    un1 = next(k for k, u in sorted(UN['pairs'].items()) if 1 in u['MAGh']['set'] and all(EL.get(e, {}).get('has_data') for e in k.split('-')))
    B('unassessed edge', **shaft, mode='static', base=un1.split('-')[0], sol=[un1.split('-')[1]])
    B('undecided edge', **shaft, mode='static', base=un2.split('-')[0], sol=[un2.split('-')[1]])
    cv = next(k for k, p in sorted(PAIRS.items()) if any(sorted(p['labels_alt'].get(t, p['truth'])) != sorted(p['truth']) for t in ('thr1', 'thr5', 'thr10', 'halfTm')))
    B('convention-dependent label', **shaft, mode='static', base=cv.split('-')[0], sol=[cv.split('-')[1]])
    df = next(k for k, p in sorted(PAIRS.items()) if p.get('in_learning') and sorted(p['pred']) != sorted(p['truth']))
    B('model differs from label', **shaft, mode='static', base=df.split('-')[0], sol=[df.split('-')[1]])
    B('allotrope caveat Ni-Fe', **shaft, mode='static', base='Ni', sol=['Fe'])
    B('steel base', **shaft, mode='static', base='Fe', sol=['Cr'])
    B('element outside the set', **shaft, mode='static', base='Fe', sol=['C'])
    B('service conditions', **shaft, mode='static', base='Ti', sol=['Al'], ts=150, env='salt air', proc='cast')
    B('freezing range, cast', **shaft, mode='static', base='Al', sol=['Cu', 'Si'], win={'Cu': [0.02, 700], 'Si': [0.05, 700]}, ts=20, proc='cast')
    B('freezing range, additive, one solute', **shaft, mode='static', base='Cu', sol=['Ni'], win={'Ni': [0.1, 1000]}, ts=150, proc='additive')
    hot = next(t for t in range(50, 3000, 50) if (hom_of(dict(base='Al', sol=['Cu'], win={'Cu': [0.02, 700]}, ts=t)) or {}).get('flag'))
    B('service temperature above the creep flag', **shaft, mode='static', base='Al', sol=['Cu'], win={'Cu': [0.02, 700]}, ts=hot)
    B('service temperature, window not set', **shaft, mode='static', base='Al', sol=['Cu'], ts=hot)
    B('CoCrFeMnNi', part='plate', base='Co', sol=['Cr', 'Fe', 'Mn', 'Ni'], win={s: [0.2, 1200] for s in ('Cr', 'Fe', 'Mn', 'Ni')})
    B('Ti-6Al-4V dilute', **shaft, mode='reversed', m=next(i for i in mids if 'Ti-6Al-4V' in MAT[i]['name']), base='Ti', sol=['Al', 'V'], win={'Al': [0.10, 1000], 'V': [0.036, 1000]})
    for fam, mode in (('steel', 'reversed'), ('al', 'reversed'), ('ceramic', 'static'), ('cu', 'general')):
        for mid in [i for i in mids if MAT[i]['family'] == fam][:3]: B(f'material {mid}', **shaft, mode=mode, m=mid, base=FAM_BASE.get(fam, 'Al'), sol=[])
    mix = [i for i in mids if (MAT[i]['props'].get('co2') or {}).get('lca') == 'supply_mix'][:2]
    for mid in mix: B(f'supply-mix CO2 {mid}', **shaft, mode='static', m=mid, base='Al')
    sn = [i for i in mids if i in MACH['by_id']][:2]
    for mid in sn: B(f'mapped S/N curve {mid}', **shaft, mode='reversed', m=mid, base=FAM_BASE.get(MAT[mid]['family'], 'Al'))
    # a narrow solution-treatment window and an unresolved boundary, searched on the default settings
    found = {}
    for k in sorted(WIN['sys']):
        for base, s in (k.split('-'), k.split('-')[::-1]):
            w = win_at(base, s, None)
            if not w: continue
            if 'narrow' not in found:   # a composition just under the largest solvus composition leaves a window narrower than two grid steps
                r = w['v']['w'].get('ref')
                for frac in ((0.999, 0.99, 0.97) if r and r.get('cmax') else ()):
                    w2 = win_at(base, s, [r['cmax'][0] * frac, w['Ta']])
                    if any(a[2] in 'vtgu' and a[3] == 'l' and a[1] - a[0] < 2 * w2['step'] for a in w2['iv']): found['narrow'] = (base, s, [r['cmax'][0] * frac, w['Ta']]); break
            if 'unres' not in found and w['L'] and w['L']['kind'] in ('u', 'x'): found['unres'] = (base, s)
            if 'xkind' not in found and 'x' in w['v']['kd']: found['xkind'] = (base, s, [0.05, w['v']['T'][w['v']['kd'].index('x')] + 1])
            if 'solo' not in found and any(p.get('solo') for p in w['v']['w']['phases']): found['solo'] = (base, s)
    for n, f in sorted(found.items()): B(f'{n} window {f[0]}-{f[1]}', **shaft, mode='static', base=f[0], sol=[f[1]], **({'win': {f[1]: f[2]}} if len(f) > 2 else {}))
    nA = len(briefs)
    # ---- B. seeded random briefs
    for i in range(400):
        base = rnd.choice(SYMS) if rnd.random() < 0.95 else None
        sol = rnd.sample(SYMS + ['C', 'N'], rnd.choice([0, 1, 1, 2, 2, 3, 4]))
        b = dict(base=base, sol=sol) if base else dict(sol=sol)
        if rnd.random() < 0.7: b.update(part='Shaft', el='shaft', mode=rnd.choice(['static', 'reversed', 'general']))
        if rnd.random() < 0.6: b['m'] = rnd.choice(mids)
        if rnd.random() < 0.45: b['ts'] = rnd.choice([150, -40, 600, '', '250', 20, 900])
        if rnd.random() < 0.2: b['env'] = 'sea water'
        if rnd.random() < 0.35: b['proc'] = rnd.choice(['wrought', 'cast', 'additive', 'powder'])
        if rnd.random() < 0.7: b['win'] = {s: [round(rnd.choice([0.002, 0.01, 0.05, 0.12, 0.3]) * rnd.uniform(0.5, 1.5), 5), round(rnd.uniform(300, 1900), 1)] for s in sol if rnd.random() < 0.8}
        B(f'random {i}', **b)
    return names, briefs, nA

def run(module=None, verbose=True):
    """returns the list of mismatches"""
    bad = []
    names, briefs, nA = build_cases()
    rnd = random.Random(7)
    sides = [(a, b) for k in sorted(WIN['sys']) for a, b in (k.split('-'), k.split('-')[::-1])]
    wcalls = [(a, b, None) for a, b in sides[::7]] + [(a, b, [round(rnd.uniform(0.001, 0.4), 4), round(rnd.uniform(250, 2400), 1)]) for a, b in rnd.sample(sides, 400)]
    comps = [{'Ti': 90, 'Al': 6, 'V': 4}, {'Co': 1, 'Cr': 1, 'Fe': 1, 'Mn': 1, 'Ni': 1}, {'Al': 95.5, 'Cu': 4.5}, {'Ni': 60, 'Fe': 40}, {'Fe': 82, 'Cr': 18}]
    for i in range(80):
        es = rnd.sample(SYMS, rnd.choice([2, 2, 3, 3, 4, 5])); comps.append({e: round(rnd.choice([1, 1, 1, 0.3, 0.1, 5, 20]) * rnd.uniform(0.5, 1.5), 3) for e in es})
    calls = ([dict(fn='verifyItems', args=[b]) for b in briefs] + [dict(fn='compOf', args=[b]) for b in briefs] + [dict(fn='hom', args=[b]) for b in briefs] + [dict(fn='condCounts', args=[s]) for s in SYMS]
             + [dict(fn='alloFlag', args=[a, b]) for a, b in sides] + [dict(fn='winAt', args=list(w)) for w in wcalls] + [dict(fn='cand', args=[c]) for c in comps])
    res = node(calls, module); it = iter(res)
    stats = dict(briefs=len(briefs), constructed=nA, items=0, item_ids=set(), sides=len(sides), allotrope_sides=0, windows=len(wcalls), compositions=len(comps))
    # verifyItems
    for name, b in zip(names, briefs):
        r = next(it)
        if 'err' in r: bad.append(f'{name}: JS error {r["err"][:200]}'); continue
        js = {(x['id'], x['key']): (x['pri'], x['grade'], x['num']) for x in r['ok']}; py = items(b)
        if len(js) != len(r['ok']): bad.append(f'{name}: duplicate items')
        if set(js) != set(py): bad.append(f'{name}: items differ, only JS {sorted(set(js) - set(py))}, only Python {sorted(set(py) - set(js))}'); continue
        for k in py:
            if not close(list(js[k]), list(py[k])): bad.append(f'{name}: {k} JS {js[k]} Python {py[k]}')
        if [x['pri'] for x in r['ok']] != sorted(x['pri'] for x in r['ok']): bad.append(f'{name}: list is not in priority order')
        if not all(x['ok'] for x in r['ok']): bad.append(f'{name}: an item lacks what / why / check / source / link')
        stats['items'] += len(py); stats['item_ids'] |= {k[0] for k in py}
    for name, b in zip(names, briefs):
        r = next(it)
        if not close(r.get('ok'), comp_of(b)): bad.append(f'{name}: composition JS {r.get("ok")} Python {comp_of(b)}')
    for name, b in zip(names, briefs):
        r = next(it); e = hom_of(b)
        if not close(r.get('ok'), e): bad.append(f'{name}: homologous temperature JS {r.get("ok")} Python {e}')
        stats['hom_solidus'] = stats.get('hom_solidus', 0) + bool(e and e['ref'] == 'solidus'); stats['hom_flag'] = stats.get('hom_flag', 0) + bool(e and e['flag'])
    for s in SYMS:
        r = next(it)
        if r.get('ok') != cond_counts(s): bad.append(f'condCounts {s}: JS {r.get("ok")} Python {cond_counts(s)}')
    for a, b in sides:
        r = next(it); e = allo(a, b); stats['allotrope_sides'] += bool(e)
        if r.get('ok') != e: bad.append(f'alloFlag {a} in base, solute {b}: JS {r.get("ok")} Python {e}')
    for a, b, w in wcalls:
        r = next(it); p = win_at(a, b, w)
        e = None if p is None else dict(c0=p['c0'], Ta=p['Ta'], set=p['set'], state=p['st']['state'], f=p['st']['f'], s=p['st'].get('s'), kind=p['L']['kind'] if p['L'] else None, iv=p['iv'], step=p['step'])
        if not close(r.get('ok'), e): bad.append(f'winAt {a} {b} {w}: JS {json.dumps(r.get("ok"))[:300]} Python {json.dumps(e)[:300]}')
    for c in comps:
        r = next(it); e = cand(c)
        if not close(r.get('ok'), e): bad.append(f'cand {c}: JS {json.dumps(r.get("ok"))[:400]} Python {json.dumps(e)[:400]}')
    # ---- acceptance cases of the plan (on the Python side, which the JS has just been compared with)
    by = dict(zip(names, briefs))
    cc = items(by['CoCrFeMnNi']); ids = {k[0] for k in cc}
    if ids & {'edge-unassessed', 'edge-undecided', 'edge-nodata'} or 'multi-sketch' not in ids: bad.append(f'CoCrFeMnNi: expected no unassessed edge and a Sketch item, got {sorted(ids)}')
    for n in ('unassessed edge', 'undecided edge'):
        first = res[names.index(n)]['ok'][0] if 'ok' in res[names.index(n)] and res[names.index(n)]['ok'] else {}
        if n == 'undecided edge' and first.get('id') != 'edge-undecided': bad.append(f'{n}: the undecided edge is not listed first ({first.get("id")})')
    want = {'unassessed edge': 'edge-unassessed', 'undecided edge': 'edge-undecided', 'convention-dependent label': 'edge-convention', 'model differs from label': 'edge-model-differs', 'allotrope caveat Ni-Fe': 'win-allotrope',
            'steel base': 'base-steel', 'element outside the set': 'sol-nodata', 'service conditions': 'service-temp', 'empty thread': 'no-need', 'Ti-6Al-4V dilute': 'rules-dilute', 'CoCrFeMnNi': 'rules-mpea'}
    want.update({n: 'win-narrow' for n in names if n.startswith('narrow window')}); want.update({n: 'win-unresolved' for n in names if n.startswith('unres window')}); want.update({n: 'win-unresolved' for n in names if n.startswith('xkind window')}); want.update({n: 'win-solo' for n in names if n.startswith('solo window')})
    want.update({n: 'need-co2-mix' for n in names if n.startswith('supply-mix')}); want.update({n: 'need-fatigue-mean' for n in names if n.startswith('mapped S/N')})
    want.update({'freezing range, cast': 'freeze-range', 'freezing range, additive, one solute': 'freeze-range'})
    g = lambda n: {k[0]: v for k, v in items(by[n]).items()}.get('service-temp', (None, None, {}))
    if g('service temperature above the creep flag')[:2] != (0, 'assessed') or g('service temperature above the creep flag')[2].get('flag') is not True: bad.append('a service temperature above the flag is not listed first as an assessed item')
    if g('service temperature, window not set')[1] != 'na': bad.append('a service temperature without a window composition is not graded "not assessed"')
    if g('freezing range, cast')[1] != 'sketch': bad.append('two solutes: the solidus-based service item is not a sketch')
    if not stats.get('hom_solidus') or not stats.get('hom_flag'): bad.append('no brief exercises the solidus-based homologous temperature or its flag')
    for n, i in want.items():
        if i not in {k[0] for k in items(by[n])}: bad.append(f'constructed brief "{n}" does not fire {i}')
    if 'need-brittle' not in stats['item_ids'] or 'need-fatigue-estimate' not in stats['item_ids'] or 'need-fatigue-none' not in stats['item_ids']: bad.append('a need trigger is never exercised')
    stats['item_ids'] = sorted(stats['item_ids'])
    return bad, stats

MUTATIONS = [
    ('undecided test', "undecided: !u.MAGh.set.includes(1)", "undecided: !u.MAGh.set.includes(2)"),
    ('label variants compared', "!same(p.labels_alt[t], p.truth)", "same(p.labels_alt[t], p.truth)"),
    ('model differs', "!same(p.pred, p.truth)", "same(p.pred, p.truth)"),
    ('allotrope needs continuity', "return cont && theirs.has(r.ph)", "return theirs.has(r.ph)"),
    ('allotrope partner', "theirs.has(r.partner) ?", "!theirs.has(r.partner) ?"),
    ('allotrope solvus only', "r.kind !== 'v' || !r.partner", "r.kind !== 't' || !r.partner"),
    ('condition count falls', "if (c[1]) out.falls++", "if (c[0]) out.falls++"),
    ('condition count window', "if (c[2]) out.window++", "if (c[1]) out.window++"),
    ('narrow window factor', "a[1] - a[0] < 2 * w.step", "a[1] - a[0] < 20 * w.step"),
    ('narrow window ends at the liquid', "a[2] !== 'l' && a[3] === 'l' && a[1]", "a[2] !== 'l' && a[1]"),
    ('grid step', "(v.T[v.T.length - 1] - v.T[0]) / (v.T.length - 1)", "(v.T[v.T.length - 1] - v.T[0]) / v.T.length"),
    ('default composition', "r?.c_half ?? (top", "r?.cmax?.[0] ?? (top"),
    ('default temperature', "Math.min(Math.max(v.w.Tref, v.T[0]), v.T[v.T.length - 1])\n  const run", "v.T[0]\n  const run"),
    ('dilute comparison', "c[top] > DL.threshold) add('rules-dilute'", "c[top] >= 0) add('rules-dilute'"),
    ('balance of the base', "{ [base]: 1 - sum, ...c }", "{ [base]: 1, ...c }"),
    ('homologous temperature against the solidus', "const hom = (+ts + K0) / so.Ts", "const hom = +ts / so.Ts"),
    ('homologous temperature against the base', "{ hom: (+ts + K0) / Tm,", "{ hom: +ts / Tm,"),
    ('creep flag comparison', "flag: line != null && hom > line", "flag: line != null && hom < line"),
    ('lowest solidus of the solutes', "if (out.Ts == null || t < out.Ts)", "if (out.Ts == null || t > out.Ts)"),
    ('solidus at the window composition', "const e = freezeAt(fzSide(D.fz, pk(base, s), base), w[0])\n    const t", "const e = freezeAt(fzSide(D.fz, pk(base, s), base), w[0] / 2)\n    const t"),
    ('solidus needs a set window', "if (!w || !D.pairIndex[pk(base, s)]) continue\n    const e", "if (!D.pairIndex[pk(base, s)]) continue\n    const e"),
    ('low end of the solidus bracket', "const t = e.status === 'ok' ? e.TS[0] : null", "const t = e.status === 'ok' ? e.TS[1] : null"),
    ('service item: sketch with several solutes', "H.flag ? 0 : 1, multi ? 'sketch' : 'assessed'", "H.flag ? 0 : 1, 'assessed'"),
    ('service item: flagged first', "add('service-temp', base, H.flag ? 0 : 1,", "add('service-temp', base, 1,"),
    ('not assessed grade', "add('service-env', '', 1, 'na'", "add('service-env', '', 1, 'estimate'"),
    ('freezing item only for processes that freeze in the part', "FREEZE_PROC.includes(b.proc)) for", "b.proc) for"),
    ('freezing item: Scheil range', "sch0: sc.range[0], sch1: sc.range[1]", "sch0: e.eq[0], sch1: e.eq[1]"),
    ('freezing item: rank at the window composition', "R = rankAt(D.fz, base, w[0])", "R = rankAt(D.fz, base, D.fz.meta.c_ref)"),
    ('fatigue mapped curve', "if (D.machine?.by_id?.[m.id]) return 'sn'", "if (D.machine?.by_id?.[m.name]) return 'sn'"),
    ('fatigue steel rule', "m.family === 'steel' && m.props.uts ? 'steel' : 'none'", "m.props.uts ? 'steel' : 'none'"),
    ('supply mix', "co2?.lca === 'supply_mix'", "co2?.lca === 'primary'"),
    ('brittle family', "D.brittle.includes(m.family)", "!D.brittle.includes(m.family)"),
    ('other family', "BASE_OF[m.family] !== base", "BASE_OF[m.family] === base"),
    ('precedent needs both tables empty', "!pr.mpea.n && !pr.conv.n", "!pr.mpea.n"),
    ('composition distance', "return d / 2 }", "return d }"),
    ('exact element set', "if (Object.keys(r.c).sort().join() === E) n++", "if (Object.keys(r.c).length === Object.keys(c).length) n++"),
    ('sketch from three elements', "if (els.length >= 3)", "if (els.length >= 2)"),
    ('two-phase item', "if (w.st.state === 'two phase') add", "if (w.st.state === 'single phase') add"),
    ('unresolved kinds', "'ux'.includes(w.L.kind)", "'u'.includes(w.L.kind)"),
    ('steel base', "if (base === 'Fe') add", "if (base === 'Ni') add"),
    ('priority order', "x[0].pri - y[0].pri || x[1] - y[1]", "x[1] - y[1]"),
    ('compare: solute composition', "st: age(v, c[s], Ta)", "st: age(v, c[top], Ta)"),
    ('compare: intermetallic edges', "e.p.truth.includes('intermetallic')", "e.p.truth.includes('partial')"),
    ('compare: largest element', "c[y] - c[x] || x.localeCompare(y)), top = order[0]", "c[x] - c[y] || x.localeCompare(y)), top = order[0]"),
]

if __name__ == '__main__':
    bad, stats = run()
    print(f"{stats['briefs']} briefs ({stats['constructed']} constructed), {stats['items']} items of {len(stats['item_ids'])} kinds; {stats['sides']} sides ({stats['allotrope_sides']} with the allotrope caveat); "
          f"{stats['windows']} window settings; {stats['compositions']} compositions")
    for x in bad[:40]: print('  MISMATCH', x)
    ALL_IDS = set(re.findall(r"add\((?:e\.undecided \? )?'([a-z0-9-]+)'", (LIB / 'thread.js').read_text())) | {'edge-unassessed', 'rules-mpea'}
    ALL_IDS -= {'win-none'}   # needs an assessed pair without a served grid: none exists (solubility.json meta.missing is empty)
    missing = sorted(ALL_IDS - set(stats['item_ids']))
    if missing: bad.append(f'triggers never exercised: {missing}'); print('  MISMATCH', bad[-1])
    mut = None
    if '--mutate' in sys.argv and not bad:
        src = (LIB / 'thread.js').read_text(); caught = 0; mut = []
        tmp = Path(tempfile.mkdtemp(prefix='thread_mut_'))
        try:
            for f in ('windows.js', 'design.js', 'freezing.js'): shutil.copy(LIB / f, tmp / f)
            for name, a, b in MUTATIONS:
                if src.count(a) != 1: print(f'  mutation "{name}": target text found {src.count(a)} times'); mut.append((name, False)); continue
                (tmp / 'thread.js').write_text(src.replace(a, b))
                try: mb, _ = run(tmp / 'thread.js')
                except Exception as e: mb = [f'crash {e}']
                ok = len(mb) > 0; caught += ok; mut.append((name, ok))
                print(f'  mutation {name}: {"caught (" + str(len(mb)) + ")" if ok else "NOT CAUGHT"}')
        finally: shutil.rmtree(tmp, ignore_errors=True)
        if caught != len(MUTATIONS): bad.append(f'{len(MUTATIONS) - caught} mutations not caught')
    status = 'PASS' if not bad else 'FAIL'
    out = dict(status=status, mismatches=len(bad), briefs=stats['briefs'], constructed_briefs=stats['constructed'], items_compared=stats['items'], trigger_kinds=len(stats['item_ids']),
               sides=stats['sides'], allotrope_sides=stats['allotrope_sides'], window_settings=stats['windows'], compositions=stats['compositions'])
    if mut is not None: out['mutations'] = len(mut); out['mutations_caught'] = sum(ok for _, ok in mut)
    out['date'] = datetime.date.today().isoformat()
    if '--mutate' in sys.argv or bad: json.dump(out, open(DATA / 'thread_verify.json', 'w'), indent=1)
    print(f"{status}: {len(bad)} mismatches" + (f"; {out['mutations_caught']} of {out['mutations']} mutations caught" if mut is not None else ''))
    sys.exit(0 if not bad else 1)
