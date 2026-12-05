#!/usr/bin/env python3
"""build_phase.py -- phase diagrams for the explorer from the pycalphad vertex grids (referee3/grids_v21: loader-corrected, low-temperature band, ordered states renamed as in labels v2.1).

For every system with a grid it writes
  public/phasegrid/<pair>.json  compact field map for the interactive diagram:
        {pair, T:[K...], x:[x_B...], fields:[signature...], rows:[[ [fid, run_length, xv1*1000, xv2*1000, ...], ...] per T]}
        a field signature lists the coexisting phases of a cell (two FCC_A1 vertices -> "FCC + FCC": a
        miscibility gap stays visible); vertex compositions are stored for multi-phase runs (tie-line ends)
  public/phase/<pair>.png       static rendering of the same grid (thumbnails / print)
The vertex grids are the ones the v2.1 labels were extracted from; the earlier site images keyed cells on the
set of phase names and so hid every same-structure miscibility gap.

Run: /home/faiz/softwares/mambaforge3/envs/pafi/bin/python build_phase.py [nproc]
"""
import sys, os, json, re
from pathlib import Path
from multiprocessing import Pool
import numpy as np

HERE = Path(__file__).resolve().parent
RD = HERE.parent / 'referee2'
sys.path.insert(0, str(RD))
GRID = RD.parent / 'referee3/grids_v21'
OUTJ = HERE / 'public/phasegrid'; OUTP = HERE / 'public/phase'
OUTJ.mkdir(parents=True, exist_ok=True)
# temperature at which the immiscible class is read (labels v2.1, referee3/r3_labels.py): 298.15 K, or the highest fully solid isotherm below it
TREAD = {p: round(float(v['T_read']), 1) for p, v in json.load(open(RD.parent / 'referee3/r3_labels.json'))['info'].items() if v and 'T_read' in v}
TINTS = ['#cce3fd', '#fde0cf', '#c9f0e4', '#fcebbf', '#fbdcea', '#cfe8d3', '#dcd5f8', '#fbd3d3', '#d6eef5', '#efe3cf']
INK = '#1d2433'


def build(f):
    import matplotlib; matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.colors import ListedColormap
    import extract_labels as X
    pair = Path(f).stem
    T, x, ph, Xv, NP = X.load(f)
    NT, NX = ph.shape[:2]
    C = [[X.cell(ph, Xv, NP, ti, xi) for xi in range(NX)] for ti in range(NT)]
    icap = NT
    for ti in range(NT):
        if all(c and all(X.is_fluid(p) for p, _ in c) for c in C[ti]): icap = ti; break
    itop = min(NT, icap + 6)
    fields, rows = {}, []
    sig = np.empty((itop, NX), object)
    for ti in range(itop):
        runs, xi = [], 0
        for k in range(NX): sig[ti, k] = ' + '.join(p for p, _ in C[ti][k])
        while xi < NX:
            j = xi
            while j + 1 < NX and sig[ti, j + 1] == sig[ti, xi]: j += 1
            fid = fields.setdefault(sig[ti, xi], len(fields)); m = C[ti][(xi + j) // 2]
            r = [fid, j - xi + 1]
            if len(m) > 1: r += [int(round(v * 1000)) for _, v in m]
            runs.append(r); xi = j + 1
        rows.append(runs)
    out = dict(pair=pair, T_read=TREAD[pair], T=[round(float(t), 1) for t in T[:itop]], x=[round(float(v), 4) for v in x],
               fields=list(fields), rows=rows, tdb=str(np.load(f)['tdb']))
    json.dump(out, open(OUTJ / f'{pair}.json', 'w'), separators=(',', ':'))

    # ---- static PNG (Celsius axis, at.% B) ----
    keys = list(fields)
    solid1 = [k for k in keys if k and '+' not in k and not X.is_fluid(k)]
    col = []
    for k in keys:
        if not k: col.append('#f4f4f4')
        elif '+' in k: col.append('#ffffff')
        elif X.is_fluid(k): col.append('#eeeeee')
        else: col.append(TINTS[solid1.index(k) % len(TINTS)])
    idx = np.vectorize(fields.get)(sig).astype(int)
    Tc = np.array(out['T']) - 273.15; xp = np.array(out['x']) * 100
    A, B = pair.split('-')
    fig, ax = plt.subplots(figsize=(4.4, 5.2), dpi=160)
    ax.imshow(idx, origin='lower', aspect='auto', extent=[xp[0], xp[-1], Tc[0], Tc[-1]], interpolation='nearest',
              cmap=ListedColormap(col), vmin=-0.5, vmax=len(keys) - 0.5)
    bx = np.diff(idx, axis=1) != 0; by_ = np.diff(idx, axis=0) != 0
    yy, xx = np.where(bx); ax.scatter((xp[xx] + xp[xx + 1]) / 2, Tc[yy], s=0.35, color=INK, lw=0)
    yy, xx = np.where(by_); ax.scatter(xp[xx], (Tc[yy] + Tc[yy + 1]) / 2, s=0.35, color=INK, lw=0)

    def short(k):
        k = k.replace('LIQUID', 'L').replace('#ORD', "'")
        k = re.sub(r'_(C15B|D8L|A\d+|B\d+|C\d+|D\d+\w*|L\d+\w*)\b', '', k)
        out_ = []
        for tok in k.split(' '):
            if any(ch.isdigit() for ch in tok) or tok in (A.upper() + B.upper(), B.upper() + A.upper()):
                for e in (A, B): tok = tok.replace(e.upper(), e)
            out_.append(tok)
        return ' '.join(out_)
    placed = []
    for sz, i, k in sorted(((int((idx == i).sum()), i, k) for i, k in enumerate(keys)), reverse=True):
        if sz < 0.025 * idx.size or not k: continue
        m = idx == i; yi, xi = np.where(m)
        j = np.argmin((yi - yi.mean()) ** 2 / (itop ** 2) + (xi - xi.mean()) ** 2 / (NX ** 2))
        fx, fy = xi[j] / NX, yi[j] / itop; lab = short(k); wf = 0.021 * len(lab)
        if any(abs(fx - px) < (wf + pw) / 2 + 0.02 and abs(fy - py) < 0.06 for px, py, pw in placed): continue
        placed.append((fx, fy, wf)); fx = min(max(fx, wf / 2 + 0.01), 1 - wf / 2 - 0.01)
        ax.text(xp[0] + fx * (xp[-1] - xp[0]), Tc[yi[j]], lab, fontsize=6.2, ha='center', va='center', color=INK)
    ax.set_xlabel(f'at.% {B}', fontsize=8); ax.set_ylabel('T (°C)', fontsize=8)
    ax.tick_params(labelsize=7, color='#777777'); [s.set_color('#777777') for s in ax.spines.values()]
    ax.set_title(f'{A}–{B}', fontsize=9, loc='left', color=INK)
    fig.tight_layout(); fig.savefig(OUTP / f'{pair}.png', facecolor='white'); plt.close(fig)
    return pair, len(fields)


if __name__ == '__main__':
    files = sorted(str(p) for p in GRID.glob('*.npz'))
    with Pool(int(sys.argv[1]) if len(sys.argv) > 1 else 32) as pool:
        res = pool.map(build, files, chunksize=4)
    print('built', len(res), 'phase grids; fields per system median', int(np.median([n for _, n in res])))
