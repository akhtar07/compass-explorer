#!/usr/bin/env python3
"""build_solubility.py -- terminal solid solubility and classical-rule fields for the explorer.

Writes public/data/solubility.json:
  sys[pair] = {T: [K], sA: [x_B in the A-terminal phase], sB: [x_A in the B-terminal phase],
               maxA: [s, T] (largest solubility of B in A over the solid range), maxB: [s, T],
               TmA, TmB (onset of melting at the pure ends, K), inter: [intermediate phase names],
               iso: bool (continuous solid solution at some temperature),
               dH_mie (Miedema equiatomic formation enthalpy, kJ/mol, the paper's implementation),
               dphi_mie, dnws13_mie (Miedema |delta phi*|, |delta n_ws^1/3|),
               dr_A, dr_B (size mismatch |r_A - r_B| / r_solvent, %, metallic radii), dX (|X_A - X_B|, Pauling)}
  el[sym] = {r: metallic radius (A), X: Pauling electronegativity}   (pymatgen, cited in meta)
               segA / segB: what every point of sA / sB is. Runs [i0, i1, terminal phase, kind, partner phase, partner type]
               over the temperature index (i1 inclusive), one run per contiguous stretch of the same four names. Kinds:
                 v solvus          the terminal phase ends against a different solid phase (partner named)
                 t transus         as v, but the partner is another terminal phase of the same element (an allotrope)
                 g miscibility gap the partner is the same phase at another composition
                 l solidus         the partner is the liquid
                 u unresolved      the next grid cell holds no vertex of the terminal phase: s is a grid coordinate
                 c continuous      one phase at every composition (no boundary; s is null)
                 x single-phase at every composition but the structure name changes along it with no resolved
                                   two-phase cell (s is null)
                 m no solid terminal phase at this temperature (molten end; s is null)
               partner type: ord (ordered state, name ends #ORD), int (other intermediate phase), sol (a solution phase:
               a name that is the terminal phase of A or B at some temperature), liq, same.
Also writes public/data/windows.json (see windows_side below): tie-line partner compositions and, per base-solute
side, the per-phase maxima of every branch kind and the solvus-only design numbers.
Solubility curves come from referee3/labels_v21_auto.json, i.e. extract_labels.analyse() on the
pycalphad vertex grids the v2.1 labels were read from (referee3/grids_v21, referee3/r3_labels.py) (s is the tie-line end composition, not a cell edge).
Null where the terminal phase is not a single solid phase at that temperature.
The classification is read from the same grids (referee3/grids_v21) with extract_labels.load / cell; sA, sB, maxA, maxB are unchanged.
Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_solubility.py [nproc]   (from compass-app/)
"""
import json, sys, math, warnings
from multiprocessing import Pool
from pathlib import Path
import numpy as np
warnings.filterwarnings('ignore')
import importlib.metadata as md
from pymatgen.core import Element

HERE = Path(__file__).resolve().parent; NC = HERE.parent
sys.path.insert(0, str(NC / 'referee2'))
import os; os.chdir(NC)
import r2_common as R

DATA = HERE / 'public/data'
PAIRS = json.load(open(DATA / 'pairs.json'))
AUTO = json.load(open(NC / 'referee3/labels_v21_auto.json'))

def r4(v):
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else round(float(v), 5)

D = R.Data(labels='data/processed/labels/phase_labels_970_v2.1.csv', compass='referee2/descriptors/features_compass_v9c.csv')
MIE = {p: D.XMIE[i] for i, p in enumerate(D.df['pair'])}

els = sorted({x for p in PAIRS for x in (p['A'], p['B'])})
EL = {}
for e in els:
    E = Element(e)
    r = E.metallic_radius; X = E.X
    EL[e] = {'r': None if r is None or (isinstance(r, float) and math.isnan(r)) else float(r),
             'X': None if X is None or (isinstance(X, float) and math.isnan(X)) else float(X)}


GRIDS = NC / 'referee3/grids_v21'
SKINDS = 'vtglu'          # kinds that carry a composition


def classify(pair):
    """Branch kind, terminal phase and tie-line partner of every isotherm, both sides, from the vertex grid."""
    import extract_labels as X
    f = str(GRIDS / f'{pair}.npz')
    a = X.analyse(f)
    T, x, ph, Xv, NP = X.load(f)
    NT = len(a['T']); NX = ph.shape[1]
    C = [[X.cell(ph, Xv, NP, ti, xi) for xi in range(NX)] for ti in range(NT)]
    term = {'A': [None] * NT, 'B': [None] * NT}
    for ti in range(NT):
        ca, cb = C[ti][0], C[ti][-1]
        if ca and not X.is_fluid(ca[0][0]): term['A'][ti] = ca[0][0]
        if cb and not X.is_fluid(cb[-1][0]): term['B'][ti] = cb[-1][0]
    solution = set(a['solution']); inter = set(a['inter']); iso = set(a['iso_T'])
    out = {}
    for side in 'AB':
        own = {p for p in term[side] if p}
        rows = []
        for ti in range(NT):
            row = C[ti]; pa = term[side][ti]
            if float(T[ti]) in iso:
                rows.append((pa, 'c' if all(c[0][0] == pa for c in row) else 'x', None, None, None)); continue
            if pa is None: rows.append((None, 'm', None, None, None)); continue
            if side == 'A':
                k = 0
                while k < NX and len(row[k]) == 1 and row[k][0][0] == pa: k += 1
                cb = row[min(k, NX - 1)]
            else:
                k = NX - 1
                while k >= 0 and len(row[k]) == 1 and row[k][0][0] == pa: k -= 1
                cb = row[max(k, 0)]
            # composition measured from the terminal end, so both sides read the same way
            u = [(p, xb if side == 'A' else 1 - xb) for p, xb in cb]
            mine = [v for p, v in u if p == pa]
            if not mine:
                names = ' + '.join(p for p, _ in cb) or None
                rows.append((pa, 'u', names, None, None)); continue
            s = min(mine)
            rest = sorted(((v, p) for p, v in u if not (p == pa and v == s)), key=lambda t: (t[0] < s, abs(t[0] - s)))
            xp, pp = rest[0]
            kind = 'l' if X.is_fluid(pp) else 'g' if pp == pa else 't' if pp in own else 'v'
            ptype = 'liq' if kind == 'l' else 'same' if kind == 'g' else 'ord' if pp.endswith('#ORD') else 'int' if pp in inter else 'sol'
            rows.append((pa, kind, pp, ptype, xp))
        out[side] = rows
    return pair, a, out


def runs(rows):
    seg = []
    for i, (pa, kind, pp, ptype, _) in enumerate(rows):
        key = [pa, kind, pp, ptype]
        if seg and seg[-1][2:] == key: seg[-1][1] = i
        else: seg.append([i, i] + key)
    return seg


# ---------------------------------------------------------------- windows (all arithmetic on the served, rounded arrays)
def expand(seg, n):
    ph, kd, pt, ty = [None] * n, [None] * n, [None] * n, [None] * n
    for i0, i1, a, k, p, t in seg:
        for i in range(i0, i1 + 1): ph[i], kd[i], pt[i], ty[i] = a, k, p, t
    return ph, kd, pt, ty


def phase_runs(ph):
    """contiguous temperature-index runs of one terminal phase name (alpha and delta iron are two runs)"""
    out = []
    for i, p in enumerate(ph):
        if p is None: continue
        if out and out[-1][2] == p and out[-1][1] == i - 1: out[-1][1] = i
        else: out.append([i, i, p])
    return out


def limit_at(T, s, ph, kd, pt, xp, Tq):
    """single-phase limit of the terminal phase at temperature Tq: [phase, kind, s, partner, partner x] or None.
    Linear in T between two isotherms of the same phase, kind and partner; otherwise the isotherm at or below Tq."""
    if Tq < T[0] or Tq > T[-1]: return None
    i = max(j for j in range(len(T)) if T[j] <= Tq)
    if i + 1 < len(T) and kd[i] in SKINDS and (ph[i], kd[i], pt[i]) == (ph[i + 1], kd[i + 1], pt[i + 1]) and xp[i] is not None and xp[i + 1] is not None:
        w = (Tq - T[i]) / (T[i + 1] - T[i])
        return [ph[i], kd[i], s[i] + w * (s[i + 1] - s[i]), pt[i], xp[i] + w * (xp[i + 1] - xp[i])]
    return [ph[i], kd[i], s[i], pt[i], xp[i]]


def intervals(T, s, kd, i0, i1, c0):
    """temperature intervals inside one terminal-phase run [i0, i1] where composition c0 lies in the single-phase
    field: [Tlo, Thi, kind at the lower edge, kind at the upper edge, index of the row beyond each edge].
    Edge kinds: a branch kind where the field boundary is crossed (interpolated in T when both rows carry a
    composition); where the phase run itself begins or ends: 'floor' / 'top' (end of the grid), 'm' (the base end
    is molten beyond it), 'x' (unresolved structure change) or 'ph' (the base has another terminal phase beyond it)."""
    out_kind = lambda i: ('floor' if i < 0 else 'top') if i < 0 or i >= len(T) else kd[i] if kd[i] in 'mx' else 'ph'
    ins = lambda i: kd[i] == 'c' or (kd[i] in SKINDS and s[i] >= c0)
    out, i = [], i0
    while i <= i1:
        if not ins(i): i += 1; continue
        j = i
        while j + 1 <= i1 and ins(j + 1): j += 1
        def edge(a, b):          # a inside, b outside (neighbour in the same run)
            if kd[a] in SKINDS and kd[b] in SKINDS and s[a] != s[b]: return T[a] + (c0 - s[a]) / (s[b] - s[a]) * (T[b] - T[a])
            return T[a]
        lo = [T[i], out_kind(i - 1), None] if i == i0 else [edge(i, i - 1), kd[i - 1], i - 1]
        hi = [T[j], out_kind(j + 1), None] if j == i1 else [edge(j, j + 1), kd[j + 1], j + 1]
        out.append([lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]])
        i = j + 1
    return out


def age(T, s, ph, kd, pt, ty, xp, c0, Ta):
    """equilibrium state of composition c0 at temperature Ta, read against the terminal-phase boundary:
    dict(state, phase, kind, s, partner, ptype, xp, f) with f the lever-rule fraction of the partner phase."""
    L = limit_at(T, s, ph, kd, pt, xp, Ta)
    if L is None: return dict(state='outside the grid')
    i = max(j for j in range(len(T)) if T[j] <= Ta)
    p, k, sv, pp, xv = L
    d = dict(phase=p, kind=k, s=sv, partner=pp, ptype=ty[i], xp=xv, f=None)
    if k == 'm': d['state'] = 'no solid terminal phase'
    elif k == 'c': d['state'] = 'single phase'
    elif k == 'x': d['state'] = 'unresolved'
    elif c0 <= sv: d['state'] = 'single phase'
    elif k == 'u' or xv is None: d['state'] = 'beyond the single-phase field'
    elif c0 >= xv: d['state'] = 'beyond the first two-phase field'
    else: d['state'] = 'two phase'; d['f'] = (c0 - sv) / (xv - sv)
    return d


def windows_side(T, s, seg, xp, Tmel):
    """Design numbers of one base-solute side. Everything is equilibrium, binary, and limited by the grid
    (17.8 K, 0.67 at.%); maxima at an invariant are therefore lower bounds."""
    n = len(T); ph, kd, pt, ty = expand(seg, n)
    Tref = round(0.5 * Tmel, 1)                    # half the melting point of the pure base metal
    out = dict(Tref=Tref, phases=[])
    for i0, i1, p in phase_runs(ph):
        r = dict(ph=p, T=[T[i0], T[i1]], max={})
        for k in SKINDS:
            idx = [i for i in range(i0, i1 + 1) if kd[i] == k]
            if idx:
                m = max(idx, key=lambda i: (s[i], -i)); r['max'][k] = [s[m], T[m], pt[m], ty[m]]
        ci = [i for i in range(i0, i1 + 1) if kd[i] == 'c']
        if ci: r['cont'] = [T[ci[0]], T[ci[-1]]]
        out['phases'].append(r)
    # the phase the base has at the reference ageing temperature, and its solvus
    L = limit_at(T, s, ph, kd, pt, xp, Tref)
    if L is None or L[0] is None: return out
    i = max(j for j in range(n) if T[j] <= Tref)
    run = next(r for r in phase_runs(ph) if r[0] <= i <= r[1])
    ref = dict(ph=L[0], kind=L[1], s=None if L[2] is None else r4(L[2]), partner=L[3], ptype=ty[i], xp=None if L[4] is None else r4(L[4]))
    # The solvus branch that holds Tref: the unbroken run of solvus points around it, inside this phase run. A solvus
    # that resumes above a miscibility gap, a transus or an unresolved stretch is a different branch and is not
    # counted (Al-Zn: the 298-548 K solvus, not the 637-655 K one above the gap). A change of the partner phase
    # along an unbroken solvus (Be-Cu: B2 then BCC; Al-Ni: L1_2 then B2) does not break the branch.
    vi = []
    if L[1] == 'v' and kd[i] == 'v':
        j0 = j1 = i
        while j0 - 1 >= run[0] and kd[j0 - 1] == 'v': j0 -= 1
        while j1 + 1 <= run[1] and kd[j1 + 1] == 'v': j1 += 1
        vi = list(range(j0, j1 + 1))
    if vi:
        m = max(vi, key=lambda j: (s[j], -j))
        ref['cmax'] = [s[m], T[m]]
        if T[m] > Tref:
            ref['drop'] = r4(s[m] - L[2])                                    # supersaturation available on quenching from T(cmax) to Tref
            a = age(T, s, ph, kd, pt, ty, xp, s[m], Tref)
            ref['f'] = None if a['f'] is None else r4(a['f'])               # equilibrium fraction of the second phase at Tref for c0 = cmax
            c0 = r4(0.5 * s[m]); ref['c_half'] = c0
            iv = intervals(T, s, kd, run[0], run[1], c0)
            iv = [v for v in iv if v[1] > Tref]
            if iv:
                lo, hi, klo, khi = iv[0][:4]
                ref['win'] = [round(lo, 1), round(hi, 1), klo, khi]         # the single-phase interval of c_half that holds Tref or is the first above it, and what bounds it
    out['ref'] = ref
    return out


# reference cases for the browser arithmetic (window card): pair, side, composition as a grid index from the terminal end, ageing temperature (K)
# Eye check of the classification, 2026-12-29: the system page of each classical system was opened with the served
# field map (public/phasegrid, drawn from the same grids) beside the window card, and the branches below were read
# against the fields of the map. Base first; temperatures in K, compositions in at.% of the solute.
#   Al-Cu  FCC: solvus against AL2CU_C16 298-815 (2.01 at 815), solidus above. Field map: FCC + Al2Cu below the eutectic.
#   Al-Mg  FCC: solvus against ALMG_BETA to 708 (15.3), solidus to 16.5 at 726 (the old "maximum" was this solidus point).
#   Al-Si  FCC: solvus against DIAMOND_A4 to 833 (1.30), solidus 1.47 at 851 (old maximum: solidus point).
#   Al-Zn  FCC: solvus against HCP 298-548, miscibility gap (FCC + FCC field) 566-619 up to 28.2, solvus against HCP
#          again 637-655 (67.0, the old maximum), solidus above. The reference solvus branch is the lower one only.
#   Be-Cu  FCC of Cu: solvus against B2_BCC (ordered) to 887 (10.8), then against BCC 904-1118 (14.6), solidus above.
#   Al-Ni  FCC of Ni: solvus against FCC_4SL (the L1_2 ordered phase) to 1600 (20.4), against B2_BCC 1618-1636 (22.2), solidus.
#   Fe-Ni  BCC of Fe: solvus against L12_FCC 298-619 (4.47), transus against FCC 637-1136 (5.42 at 726: the old
#          "solubility", which is the alpha/gamma boundary), FCC continuous 1190-1671, high-temperature BCC above.
#   Cu-Ni  FCC: miscibility gap 298-601 (edge 6.2 to 53.4: the old "solubility"), continuous 619-1350.
# All eight agree with the field maps; verify_solubility.py re-derives every run from those maps without this code.
CHECK = [('Al-Cu', 'A', 2, 463.0), ('Al-Mg', 'A', 9, 450.0), ('Al-Si', 'A', 1, 500.0), ('Al-Zn', 'A', 15, 400.0), ('Be-Cu', 'B', 15, 600.0),
         ('Al-Ni', 'B', 22, 1000.0), ('Fe-Ni', 'A', 4, 700.0), ('Cu-Ni', 'A', 30, 500.0), ('Ti-V', 'A', 8, 1000.0), ('Ag-Au', 'A', 40, 800.0)]

TMEL = {e: float(v['MAGPIE_MeltingT']) for e, v in json.load(open(DATA / 'elements.json')).items() if v.get('MAGPIE_MeltingT') is not None}
with Pool(int(sys.argv[1]) if len(sys.argv) > 1 else 32) as pool:
    CLS = {k: (a, c) for k, a, c in pool.map(classify, [p['pair'] for p in PAIRS if (GRIDS / f"{p['pair']}.npz").exists()], chunksize=4)}

out, miss, win = {}, [], {}
for p in PAIRS:
    k = p['pair']; a = AUTO.get(k)
    if a is None or 'error' in a or k not in CLS: miss.append(k); continue
    T = np.array(a['T']); sA = np.array(a['sA'], float); sB = np.array(a['sB'], float)
    def mx(s):
        if not np.isfinite(s).any(): return None
        i = int(np.nanargmax(s)); return [r4(s[i]), round(float(T[i]), 1)]
    m = MIE.get(k); A, B = p['A'], p['B']
    rA, rB, XA, XB = EL[A]['r'], EL[B]['r'], EL[A]['X'], EL[B]['X']
    out[k] = dict(T=[round(float(t), 1) for t in T], sA=[r4(v) for v in sA], sB=[r4(v) for v in sB],
                  maxA=mx(sA), maxB=mx(sB), TmA=round(a['TmA'], 1), TmB=round(a['TmB'], 1),
                  inter=a['inter'], iso=len(a['iso_T']) > 0,
                  dH_mie=None if m is None or not np.isfinite(m[2]) else round(float(m[2]), 2),
                  dphi_mie=None if m is None or not np.isfinite(m[0]) else round(float(m[0]), 3),
                  dnws13_mie=None if m is None or not np.isfinite(m[1]) else round(float(m[1]), 3),
                  dr_A=None if not (rA and rB) else round(abs(rA - rB) / rA * 100, 2),
                  dr_B=None if not (rA and rB) else round(abs(rA - rB) / rB * 100, 2),
                  dX=None if XA is None or XB is None else round(abs(XA - XB), 2))
    # ---- what each point is (additive: the fields above are unchanged)
    a2, cls = CLS[k]
    assert a2['T'] == a['T'], k
    w = {}
    for side in 'AB':
        rows = cls[side]; s = out[k]['s' + side]
        assert len(rows) == len(s), k
        for (pa, kind, pp, ptype, xpv), sv in zip(rows, s):
            assert (sv is None) == (kind in 'cxm'), (k, side, kind, sv)       # every point is classified, and only boundary kinds carry a value
        seg = runs(rows); out[k]['seg' + side] = seg
        xp = [None if r[4] is None else r4(r[4]) for r in rows]
        ws = windows_side(out[k]['T'], s, seg, xp, TMEL[A if side == 'A' else B]); ws['xp'] = xp
        w[side] = ws
    win[k] = w
# a terminal-phase name that an element shows in one system only is flagged: usually a degenerate vertex at the pure end, not an allotrope
seen = {}
for k, v in out.items():
    for side, e in zip('AB', k.split('-')):
        for r in v['seg' + side]:
            if r[2]: seen.setdefault(e, {}).setdefault(r[2], set()).add(k)
nsys = {}
for k in out:
    for e in k.split('-'): nsys[e] = nsys.get(e, 0) + 1
for k, w in win.items():
    for side, e in zip('AB', k.split('-')):
        for r in w[side]['phases']:
            if nsys[e] >= 3 and len(seen[e][r['ph']]) == 1: r['solo'] = True
meta = dict(source_solubility='pycalphad vertex grids (referee3/grids_v21) analysed by referee2/extract_labels.py (referee3/labels_v21_auto.json)',
            source_miedema='referee2/r2_common.py Data._miedema (paper implementation; parameters referee2/Miedema.csv)',
            source_elements=f'pymatgen {md.version("pymatgen")}: metallic radius, Pauling electronegativity',
            n=len(out), missing=miss,
            kinds={'v': 'solvus', 't': 'transus (allotrope boundary)', 'g': 'miscibility gap', 'l': 'solidus', 'u': 'unresolved boundary (grid coordinate)',
                   'c': 'continuous solid solution', 'x': 'single phase at every composition, structure changes along it', 'm': 'no solid terminal phase'},
            definitions={'sA': 'mole fraction of B dissolved in the A-terminal solid phase (tie-line end)',
                         'maxA': '[largest sA, temperature K] over every kind of boundary; read segA for what it is',
                         'segA': '[i0, i1, terminal phase, kind, partner phase, partner type] over the temperature index, i1 inclusive',
                         'TmA': 'onset of melting at the A end (K)',
                         'dr_A': '|r_A - r_B| / r_A x 100 (Hume-Rothery 15 % rule uses the solvent radius)'})
json.dump(dict(meta=meta, el=EL, sys=out), open(DATA / 'solubility.json', 'w'), separators=(',', ':'))
print('solubility.json:', len(out), 'systems; missing', miss, '; Miedema for', sum(v['dH_mie'] is not None for v in out.values()))

# ---- windows.json
check = []
for k, side, j, Ta in CHECK:
    v = out[k]; T = v['T']; s = v['s' + side]; seg = v['seg' + side]; xp = win[k][side]['xp']
    x = np.load(GRIDS / f'{k}.npz')['x']; c0 = r4(float(x[j]) if side == 'A' else 1 - float(x[len(x) - 1 - j]))
    ph, kd, pt, ty = expand(seg, len(T))
    i = max(q for q in range(len(T)) if T[q] <= Ta)
    run = next(r for r in phase_runs(ph) if r[0] <= i <= r[1])
    iv = [[round(a, 3), round(b, 3), c, d] for a, b, c, d, _, _ in intervals(T, s, kd, run[0], run[1], c0)]
    a = age(T, s, ph, kd, pt, ty, xp, c0, Ta)
    import extract_labels as X
    Tg, xg, phg, Xg, NPg = X.load(str(GRIDS / f'{k}.npz')); col = j if side == 'A' else len(xg) - 1 - j
    Tliq = next((round(float(Tg[ti]), 1) for ti in range(len(Tg)) if any(X.is_fluid(p) for p, _ in X.cell(phg, Xg, NPg, ti, col))), None)
    check.append(dict(pair=k, side=side, j=j, col=col, c0=c0, Ta=Ta, iv=iv, Tliq=Tliq, state=a['state'], s=None if a.get('s') is None else round(a['s'], 6),
                      f=None if a.get('f') is None else round(a['f'], 6), partner=a.get('partner'), phase=a.get('phase')))
nk = {}
for v in out.values():
    for side in 'AB':
        for i0, i1, _, kind, _, _ in v['seg' + side]: nk[kind] = nk.get(kind, 0) + i1 - i0 + 1
wmeta = dict(built=__import__('datetime').date.today().isoformat(), n=len(win), n_sides=2 * len(win), points_by_kind=nk,
             grid='pycalphad vertex grids referee3/grids_v21: 17.8 K in temperature, 0.67 at.% in composition; compositions are tie-line vertex values',
             Tref='reference ageing temperature of a side = half the melting point of the pure base metal (K; MAGPIE MeltingT as served in elements.json); no ref block where that lies below the grid (298 K)',
             definitions={
                 'xp': 'composition of the tie-line partner of every boundary point, as mole fraction of the solute (null where there is none)',
                 'phases': 'per contiguous temperature run of one terminal phase: [T range], largest composition of each branch kind [s, T, partner, partner type], continuous range; solo = this element shows that terminal-phase name in this system only (of three or more systems): usually a degenerate vertex at the pure end, not an allotrope',
                 'ref': 'for the terminal phase present at Tref: boundary kind, single-phase limit s, partner; and, only when that boundary is a solvus (kind v), '
                        'cmax = largest composition on the unbroken solvus branch that holds Tref [s, T] (a solvus that resumes above a gap, a transus or an unresolved stretch is not counted; a change of partner does not break the branch), drop = cmax - s(Tref), f = lever-rule fraction of the partner at Tref for an alloy of composition cmax, '
                        'c_half = cmax / 2, win = [lower end, upper end, kind of the lower edge, kind of the upper edge] of the single-phase interval of c_half in that phase run that holds Tref or is the first above it',
                 'check': 'reference cases for the browser arithmetic: intervals of the single-phase field at c0, the state at Ta, and Tliq = the first isotherm of the grid with liquid at that composition (grid column col)'},
             limits='Equilibrium of a binary assessment only: no kinetics, no metastable precipitates, no third element. A maximum at an invariant is a lower bound (the invariant lies between two isotherms).')
json.dump(dict(meta=wmeta, check=check, sys=win), open(DATA / 'windows.json', 'w'), separators=(',', ':'))
print('windows.json:', len(win), 'systems;', nk)
