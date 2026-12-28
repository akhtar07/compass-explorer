#!/usr/bin/env python3
"""verify_engmat.py -- independent re-read of every value in public/data/engmat.json.

Does not import or reuse build_engmat.py.  Differences of method:
 * MIL-HDBK-5J and the Wood Handbook are read with `pdftotext -bbox` (word boxes); table rows are rebuilt here from the
   word coordinates, not from the -layout text the builder parses; footnote marks are recognised by their size.
 * Nuss & Eckelman Table S38 is read with xml.etree (the builder uses regular expressions on the raw XML).
 * the Ti-alloy csv is read with its own formula scanner; mass fractions use the MAGPIE atomic weights of
   public/data/elements.json (the builder uses pymatgen); densities, CO2 and CED estimates are recomputed.
 * unit factors are typed in again here.
Every property of every material is compared (printed values exactly, converted values to 4 significant figures).
Writes public/data/engmat_verify.json; exit 1 on any mismatch.  Run with python -I.
"""
import csv, json, sys, re, hashlib, zipfile, subprocess, datetime, collections
import xml.etree.ElementTree as ET
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
J = json.load(open(ROOT / 'public/data/engmat.json'))
M = {m['id']: m for m in J['materials']}
bad, checked = [], collections.Counter()
import os; DEBUG = os.environ.get('ENGMAT_DEBUG')        # material id: print the rows the verifier rebuilt for that table
MPA_PER_KSI, GCC_PER_LBIN3, MPAM_PER_KSIIN = 6.8947573, 27.6799047, 1.09884349
def near(a, b, tol=6e-4): return a is not None and b is not None and abs(a - b) <= tol * max(abs(a), abs(b), 1e-12)
def chk(mid, key, field, got, want, tol=6e-4):
    checked[key] += 1
    if isinstance(want, (int, float)) and isinstance(got, (int, float)) and not isinstance(want, bool):
        if not near(got, want, tol) and not (key == 'comp' and abs(got - want) < 2e-6): bad.append(f'{mid} {key}.{field}: file {got!r} vs raw {want!r}')
    elif got != want: bad.append(f'{mid} {key}.{field}: file {got!r} vs raw {want!r}')
def chk_range(mid, key, vals, k, exact_orig=True):
    """file property against the independently collected raw values (min..max), printed units and converted"""
    p = M[mid]['props'].get(key)
    if p is None: bad.append(f'{mid} {key}: missing in file'); return
    if not vals: bad.append(f'{mid} {key}: no raw values found by the verifier'); return
    lo, hi = min(vals), max(vals); o = p.get('orig', {})
    chk(mid, key, 'orig.lo', o.get('lo', o.get('v')), lo, 1e-12); chk(mid, key, 'orig.hi', o.get('hi', o.get('v')), hi, 1e-12)
    chk(mid, key, 'lo', p.get('lo', p.get('v')), lo * k); chk(mid, key, 'hi', p.get('hi', p.get('v')), hi * k)

for s, d in J['meta']['sources'].items():
    f = ROOT / d['file']
    if not f.exists(): bad.append(f'raw file missing: {d["file"]}'); continue
    if s != 'elem' and hashlib.sha256(f.read_bytes()).hexdigest() != d['sha256']: bad.append(f'sha256 {s}')
if bad: print('FAIL', bad); sys.exit(1)

# ---------------------------------------------------------------- word boxes -> rows
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')
def unesc(t): return t.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"').replace('&#39;', "'")
def pages_bbox(pdf, want=None):
    """{page: [(x0, y0, x1, y1, text)]} from one pass of pdftotext -bbox"""
    out, pg = {}, 0
    pr = subprocess.Popen(['pdftotext', '-bbox', str(pdf), '-'], stdout=subprocess.PIPE)
    for raw in pr.stdout:
        l = raw.decode('utf8', 'replace')
        if '<page ' in l: pg += 1; continue
        if want is not None and pg not in want: continue
        m = WORD.search(l)
        if m: out.setdefault(pg, []).append((float(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4)), unesc(m.group(5))))
    pr.wait(); return out
def rows_of(words):
    """group words into rows by vertical overlap; each row sorted left to right"""
    rows = []
    for w in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        for r in reversed(rows[-4:]):
            ov = min(r['y1'], w[3]) - max(r['y0'], w[1])
            if ov > 0.45 * min(r['y1'] - r['y0'], w[3] - w[1]): r['w'].append(w); break
        else: rows.append(dict(y0=w[1], y1=w[3], w=[w]))
    for r in rows: r['w'].sort(key=lambda w: w[0])
    return rows
VAL = re.compile(r'(\d+(?:\.\d+)?)[a-z,]*')
def values(ws):
    out = []
    for w in ws:
        m = VAL.fullmatch(w[4])
        if m: out.append(float(m.group(1)))
    return out
def compact(ws): return ''.join(w[4] for w in ws)

# ---------------------------------------------------------------- MIL-HDBK-5J design tables
mil = [m for m in J['materials'] if m['id'].startswith('mil:')]
need = set()
for m in mil:
    for p in map(int, re.search(r'PDF p\. ([\d/]+)', m['props']['sy']['loc']).group(1).split('/')): need |= {p, p + 1}
kpages = set()
for m in J['materials']:
    k = m['props'].get('kic') if m['src'] == 'mil' else None          # the handbook's K_Ic tables; other sources are checked in their own sections
    if k: kpages |= set(map(int, re.search(r'PDF p\. ([\d/]+)', k['loc']).group(1).split('/')))
B = pages_bbox(ROOT / J['meta']['sources']['mil']['file'], need | kpages | {p + d for p in kpages for d in (-1, 1)})
def page_rows(words):
    """rows of a page.  Landscape tables are printed rotated: when most long words are taller than wide, the page is read after a
    quarter turn; of the two turns, the one whose rows end (rather than start) with numbers is the reading direction."""
    long_ = [w for w in words if len(w[4]) >= 4]
    up = [w for w in long_ if (w[2] - w[0]) > 1.5 * (w[3] - w[1])]         # long words printed upright
    if len(up) >= len(long_) - len(up): return rows_of(words)
    def upright(w):   # an upright long word, or a short word on the same printed line as one ("31" of "31 January 2003")
        return any(w is u or (abs((w[1] + w[3]) - (u[1] + u[3])) < (u[3] - u[1]) and min(abs(w[0] - u[2]), abs(u[0] - w[2])) < 40) for u in up)
    rot = [w for w in words if not upright(w)]
    isnum = lambda t: re.fullmatch(r'\d+(\.\d+)?[a-z]?', t) is not None
    best = None
    for turn in (lambda w: (-w[3], w[0], -w[1], w[2], w[4]), lambda w: (w[1], -w[2], w[3], -w[0], w[4])):
        rs = rows_of([turn(w) for w in rot])
        score = sum(isnum(r['w'][-1][4]) - isnum(r['w'][0][4]) for r in rs if len(r['w']) > 3)
        if best is None or score > best[0]: best = (score, rs)
    return best[1]
ROWS = {p: page_rows(w) for p, w in B.items()}
ORIENT = ('L', 'LT', 'ST', 'T', 'L-T', 'S-T')
def table_rows(key, page):
    """rows of table `key` starting on `page`: from its title row to the next table title, at most to the end of the next page"""
    out, on = [], False
    for p in (page, page + 1):
        for r in ROWS.get(p, []):
            c = compact(r['w'])
            if c.startswith('Table'):
                if c.startswith('Table' + key.replace(' ', '')): on = True
                elif on and re.match(r'Table\d+\.\d+', c): return out
            if on: out.append(r)
    return out
FSEQ = ['Ftu', 'Fty', 'Fcy', 'Fsu', 'Fbru', 'Fbry']
def label(ws, last=None, seenE=False):
    """row label from the leading words.  Subscripts are separate words in the PDF ("F tu , ksi:", "E c , 10 3 ksi") and are
    sometimes placed on a row of their own; an F row without its subscript is then the next one of the fixed order of the tables."""
    t = [w[4] for w in ws[:4]]
    if t[0] == 'E,': return 'E'
    if t[0] == 'E': return 'Ec' if (seenE or (len(t) > 1 and t[1].startswith('c'))) else 'E'    # "E ," is E the first time; "E c ," (the c sometimes on another row) is Ec
    if t[0] == 'G,' or (t[0] == 'G' and len(t) > 1 and t[1].startswith(',')): return 'G'
    if t[0] == 'e,': return 'e'
    if t[0] == 'Physical': return 'Physical'
    m = re.match(r'(F(?:tu|ty|cy|su|bru|bry))[a-h]?,', t[0])
    if m: return m.group(1)
    if t[0] == 'F' and len(t) > 1:
        sub = t[1].rstrip(',')
        if 'F' + sub in FSEQ: return 'F' + sub if (t[1].endswith(',') or (len(t) > 2 and t[2].startswith(','))) else None     # not a footnote sentence "F tu (L) = 69"
        if t[1].startswith(',') or sub in ('b', 'c', 't'):          # subscript missing or cut: next label in the fixed order
            i = FSEQ.index(last) + 1 if last in FSEQ else 0
            return FSEQ[i] if i < len(FSEQ) else 'F?'
        return 'F?'
    return None
def after(ws, word):
    for i, w in enumerate(ws):
        if w[4].startswith(word): return ws[i + 1:]
    return ws
n_mil = 0
for m in mil:
    key = m['id'][4:]
    pages = list(map(int, re.search(r'PDF p\. ([\d/]+)', m['props']['sy']['loc']).group(1).split('/')))
    got = collections.defaultdict(list); mode = None; seen = set(); lastF = None; sawE = False; tr = []
    for pg in pages:
        for r in table_rows(key, pg):
            if id(r) in seen: continue
            if DEBUG == m['id']: print(pg, mode, ' '.join(w[4] for w in r['w'])[:150])
            seen.add(id(r)); ws = r['w']; t0 = ws[0][4].rstrip('.') or ws[0][4]; c = compact(ws); lab = label(ws, lastF, bool(got['E']) or sawE)      # "L.............." is one word in some tables
            if lab and lab.startswith('F'): lastF = lab
            if lab == 'E': sawE = True
            if lab == 'Ftu': mode = 'uts'; got[mode] += values(after(ws, 'ksi'))
            elif lab == 'Fty': mode = 'sy'; got[mode] += values(after(ws, 'ksi'))
            elif lab in ('Fcy', 'Fsu', 'Fbru', 'Fbry', 'F?', 'e', 'Ec', 'Physical') or t0.startswith('µ'): mode = None
            elif lab == 'E': mode = 'E'; got[mode] += values(after(ws, 'ksi'))
            elif lab == 'G': mode = 'G'; got[mode] += values(after(ws, 'ksi'))
            elif 'lb/in' in c and not got['rho']:
                i = next(i for i, w in enumerate(ws) if 'lb/in' in w[4]); got['rho'] += [v for v in values(ws[i + 1:]) if 0.03 <= v <= 0.4]; mode = None
                if not got['rho']: mode = 'rho'            # the value is printed slightly above or below the label row
            elif mode == 'rho' and len(ws) == 1 and VAL.fullmatch(t0) and 0.03 <= float(VAL.fullmatch(t0).group(1)) <= 0.4 and '.' in t0: got['rho'].append(float(VAL.fullmatch(t0).group(1))); mode = None
            elif mode in ('uts', 'sy') and (t0 in ORIENT or c.startswith(('L&LT', 'LT&ST'))): got[mode] += values(ws[1:])
            elif mode in ('E', 'G') and t0 in ('L', 'LT', 'ST'): got[mode] += values(ws[1:])
    if DEBUG == m['id']: print({k: v for k, v in got.items()})
    chk_range(m['id'], 'uts', got['uts'], MPA_PER_KSI); chk_range(m['id'], 'sy', got['sy'], MPA_PER_KSI)
    chk_range(m['id'], 'E', got['E'], MPA_PER_KSI); chk_range(m['id'], 'rho', got['rho'], GCC_PER_LBIN3)
    if 'G' in m['props'] or got['G']: chk_range(m['id'], 'G', got['G'], MPA_PER_KSI)
    for k in ('sy', 'uts'): chk(m['id'], k, 'n', m['props'][k].get('n'), len(got['uts' if k == 'uts' else 'sy']))
    n_mil += 1

# ---- KIc rows: every row cited in a kic locator is found again on the cited pages and its max / avg / min compared
KROW = {}
for p in sorted(kpages | {q + 1 for q in kpages}):
    rs = ROWS.get(p, [])
    for i, r in enumerate(rs):
        ws = r['w']; toks = [w[4] for w in ws]
        for j in range(len(toks) - 1, 2, -1):
            if re.fullmatch(r'\d+\.\d', toks[j]) and all(re.fullmatch(r'\d+', t) for t in toks[j - 3:j]):
                KROW.setdefault(p, []).append((' '.join(toks[:j - 3]), tuple(float(t) for t in toks[j - 3:j]), i)); break
if DEBUG == 'kic':
    for p_, v_ in KROW.items(): [print(p_, x_[0][:110], x_[1]) for x_ in v_]
n_k = 0
for m in J['materials']:
    k = m['props'].get('kic') if m['src'] == 'mil' else None
    if not k: continue
    head, cites = k['loc'].split(': ', 1)
    pages = list(map(int, re.search(r'PDF p\. ([\d/]+)', head).group(1).split('/')))
    cand = [x for p in pages for x in KROW.get(p, [])]
    mx, mn, av = [], [], []
    for c in cites.split('; '):
        alloy = c.split()[0]; ori = c.split()[-1]
        if re.match(r'\d{4}-T', alloy):                              # aluminium: "2124-T851 Plate L-T"
            form = ' '.join(c.split()[1:-1])
            hit = [x for x in cand if x[0].startswith(f'{alloy} {form} {ori} ')]
        else:                                                        # steels, titanium: alloy ... orientation, yield range checked below
            base = alloy if not alloy.startswith('Ti') else ''
            hit = [x for x in cand if (re.search(r'(^| )' + re.escape(base) + ' ', x[0]) if base else re.match(r'[LTS]-[LTS] ', x[0])) and re.search(r'(^| )' + re.escape(ori) + r'( c)? ', x[0])]
        if not hit: bad.append(f"{m['id']} kic: cited row not found again: {c}"); continue
        for h in hit: mx.append(h[1][0]); av.append(h[1][1]); mn.append(h[1][2])
    if mx:
        o = k['orig']
        # the cited rows are a subset of the candidates when several conditions of one alloy share an orientation: bound check both ways
        chk(m['id'], 'kic', 'orig.lo>=min', o.get('lo', o.get('v')) >= min(mn), True); chk(m['id'], 'kic', 'orig.hi<=max', o.get('hi', o.get('v')) <= max(mx), True)
        chk(m['id'], 'kic', 'orig.lo in rows', o.get('lo', o.get('v')) in mn, True); chk(m['id'], 'kic', 'orig.hi in rows', o.get('hi', o.get('v')) in mx, True)
        chk(m['id'], 'kic', 'lo', k.get('lo', k.get('v')), o.get('lo', o.get('v')) * MPAM_PER_KSIIN); chk(m['id'], 'kic', 'hi', k.get('hi', k.get('v')), o.get('hi', o.get('v')) * MPAM_PER_KSIIN)
        n_k += 1
    if m['id'].startswith('milk:'):
        sy = m['props']['sy']; o = sy['orig']
        txt = ' '.join(x[0] for x in cand)
        lo, hi = o.get('lo', o.get('v')), o.get('hi', o.get('v'))
        if not (re.search(rf'\b{lo:g}(-\d+)? ', txt) and re.search(rf'(\d+-)?\b{hi:g} ', txt)): bad.append(f"{m['id']} sy: yield range {lo:g}-{hi:g} ksi not found on the cited page")
        chk(m['id'], 'sy', 'lo', sy.get('lo', sy.get('v')), lo * MPA_PER_KSI); chk(m['id'], 'sy', 'hi', sy.get('hi', sy.get('v')), hi * MPA_PER_KSI)
        for key, kf in (('rho', GCC_PER_LBIN3), ('E', MPA_PER_KSI), ('G', MPA_PER_KSI)):       # inherited from the alloy's design tables
            p = m['props'].get(key)
            if not p: continue
            vals = []
            for t in re.findall(r'Table (\S+?\))', p['loc']):
                q = M['mil:' + t]['props'].get(key)
                if q: vals += [q['orig'].get('lo', q['orig'].get('v')), q['orig'].get('hi', q['orig'].get('v'))]
            chk_range(m['id'], key, vals, kf)

# ---------------------------------------------------------------- Nuss & Eckelman Table S38 (ElementTree)
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
root = ET.fromstring(zipfile.ZipFile(ROOT / J['meta']['sources']['nuss']['file']).read('word/document.xml'))
S38 = None
for tbl in root.iter(W + 'tbl'):
    rows = [[''.join(t.text or '' for t in tc.iter(W + 't')).strip() for tc in tr.findall(W + 'tc')] for tr in tbl.findall(W + 'tr')]
    if rows and 'GWP 100a[kg CO2-eq/ kg]' in rows[0]: S38 = rows
hd = S38[0]; iG, iC = hd.index('GWP 100a[kg CO2-eq/ kg]'), hd.index('CED [MJ/kg]')
def num(s):
    try: return float(s.replace(',', ''))
    except ValueError: return None
NU = {}
for i, r in enumerate(S38):
    if i == 0: continue
    g, c = [num(r[iG + k]) for k in range(3)], [num(r[iC + k]) for k in range(3)]
    if None in g or None in c: continue
    lab = r[1]
    if lab.endswith(' TOTAL'): NU.setdefault(lab[:-6], {}).setdefault('total', (i, lab, g, c))
    elif lab.isalpha() and len(lab) <= 2 and lab[0].isupper(): NU.setdefault(lab, {}).setdefault('metal', (i, lab, g, c))
# independent row classes: route rows are '<el> (...)' labels; a route counts as secondary if any cell of its row says secondary or scrap
KIND = {}
for el, d in NU.items():
    if 'metal' in d: KIND[el] = 'metal'; continue
    rr = [r for r in S38[1:] if re.match(rf'^{el}\s*\(', r[1])]
    KIND[el] = 'total_only' if not rr else 'routes_mixed' if any('secondary' in ' '.join(r).lower() or 'scrap' in ' '.join(r).lower() for r in rr) else 'routes_primary'
MIXK = ('routes_mixed', 'total_only')
def nuss(el):
    d = NU.get(el)
    return None if d is None else d.get('metal') or d.get('total')
for el, rr in J['meta']['nuss_rows'].items():
    n = nuss(el)
    if rr['form'] != ('metal' if 'metal' in NU.get(el, {}) else 'total'): bad.append(f'nuss row kind {el}')
    if rr.get('kind') != KIND.get(el): bad.append(f"nuss row class {el}: {rr.get('kind')} vs {KIND.get(el)}")
    if n is None or n[0] != rr['row'] or n[1] != rr['label']: bad.append(f'nuss row {el}: {rr} vs {n and n[:2]}')
def chk_lca(m, comp):
    for key, ix in (('co2', 2), ('ced', 3)):
        p = m['props'].get(key)
        ok = comp is not None and all(nuss(e) for e in comp)
        if not ok:
            if p is not None: bad.append(f"{m['id']} {key}: present but not derivable")
            continue
        if p is None: bad.append(f"{m['id']} {key}: missing"); continue
        for j, f in enumerate(('v', 'lo', 'hi')): chk(m['id'], key, f, p[f], sum(w * nuss(e)[ix][j] for e, w in comp.items()))
        # which kind of row each element's value was read from: primary-production row (bare symbol) or supply-weighted TOTAL row
        mix = sorted(e for e in comp if KIND[e] in MIXK)
        if len(comp) == 1:
            e = next(iter(comp)); want = {'metal': None, 'routes_primary': 'combines those primary routes only', 'routes_mixed': 'including secondary (recycled) routes', 'total_only': 'no primary-production row in the source'}[KIND[e]]
            if want and want not in (p.get('note') or ''): bad.append(f"{m['id']} {key}: note does not state row class {KIND[e]}")
        chk(m['id'], key, 'lca', p.get('lca'), 'supply_mix' if mix else 'primary')
        chk(m['id'], key, 'mix_els', p.get('mix_els'), mix or None)
        if mix: chk(m['id'], key, 'mix_w', p.get('mix_w'), sum(comp[e] for e in mix), 5e-4)
        elif 'mix_w' in p: bad.append(f"{m['id']} {key}: mix_w on a primary value")
        for e in comp:
            if f"{e}: row {nuss(e)[0]} '{nuss(e)[1]}'" not in p['loc'] and f"row {nuss(e)[0]} '{nuss(e)[1]}'" not in p['loc']: bad.append(f"{m['id']} {key}: locator does not name the row used for {e}")

# ---------------------------------------------------------------- elements, atomic weights
AE = json.load(open(ROOT / 'public/data/ashby_elements.json'))['el']
EL = json.load(open(ROOT / 'public/data/elements.json'))
AW = {e: v['MAGPIE_AtomicWeight'] for e, v in EL.items() if v.get('MAGPIE_AtomicWeight') is not None}
n_el = 0
for el, a in AE.items():
    if a.get('rho') is None:
        if 'el:' + el in M: bad.append(f'el:{el} present without density')
        continue
    m = M.get('el:' + el)
    if m is None: bad.append(f'el:{el} missing'); continue
    for key in ('rho', 'E', 'G', 'kappa'):
        if (a.get(key) is None) != (key not in m['props']): bad.append(f'el:{el} {key} presence'); continue
        if a.get(key) is not None: chk(m['id'], key, 'v', m['props'][key]['v'], a[key], 1e-12)
    chk_lca(m, {el: 1.0}); n_el += 1
if sum(1 for i in M if i.startswith('el:')) != n_el: bad.append('element count')

# ---------------------------------------------------------------- literature Ti alloys
def scan(f):
    c, i = {}, 0
    while i < len(f):
        if not f[i].isupper(): raise ValueError(f)
        e = f[i]; i += 1
        if i < len(f) and f[i].islower(): e += f[i]; i += 1
        j = i
        while j < len(f) and (f[j].isdigit() or f[j] == '.'): j += 1
        c[e] = c.get(e, 0.0) + float(f[i:j]); i = j
    t = sum(c.values()); return {e: v / t for e, v in c.items()}
with open(ROOT / J['meta']['sources']['tilit']['file'], newline='', encoding='utf8') as fh: TI = list(csv.DictReader(fh))
n_ti = 0
for r in TI:
    g = lambda k: float(r[k]) if r[k].strip() else None
    want = {}
    comp_test = g('DAR') is not None and g('DAR') < 0
    for key, col in (('E', 'YM'), ('sy', 'YS'), ('uts', 'UTS')):
        v = g(col)
        if v is None or v <= 0 or (key == 'uts' and comp_test): continue
        want[key] = v
    m = M.get('tilit:' + r['id'])
    if not want:
        if m is not None: bad.append(f"tilit:{r['id']} should be absent")
        continue
    if m is None: bad.append(f"tilit:{r['id']} missing"); continue
    n_ti += 1
    for key in ('E', 'sy', 'uts'):
        if (key in want) != (key in m['props']): bad.append(f"{m['id']} {key} presence"); continue
        if key in want:
            chk(m['id'], key, 'v', m['props'][key]['v'], want[key], 1e-12)
            e = g({'E': 'YM', 'sy': 'YS', 'uts': 'UTS'}[key] + '_err')
            chk(m['id'], key, 'err', m['props'][key].get('err'), e if e else None, 1e-12)
    at = scan(r['formula']); mw = {e: x * AW[e] for e, x in at.items()}; Wt = sum(mw.values())
    comp = {e: v / Wt for e, v in mw.items()}
    for e in comp: chk(m['id'], 'comp', e, m['comp'].get(e), comp[e], 5e-4)      # two atomic-weight tables (pymatgen, MAGPIE)
    if all(AE.get(e, {}).get('rho') for e in at): chk(m['id'], 'rho', 'v', m['props'].get('rho', {}).get('v'), Wt / sum(mw[e] / AE[e]['rho'] for e in at), 1e-3)
    elif 'rho' in m['props']: bad.append(f"{m['id']} rho present")
    chk_lca(m, comp)
    chk(m['id'], 'name', 'eid', m['name'], r['eid']); chk(m['id'], 'doi', 'R2', m['doi'], r['R2'])
if sum(1 for i in M if i.startswith('tilit:')) != n_ti: bad.append('tilit count')

# ---- MIL alloys: CO2 / CED estimates (composition from the name, or the stated base metal)
def name_comp(name):
    mm = re.search(r'\bTi(?:-[\d.]+[A-Z][a-z]?)+', name)
    if not mm: return None
    c = {}
    for part in mm.group(0).split('-')[1:]:
        x = re.match(r'([\d.]+)([A-Za-z]+)', part); c[x.group(2)] = c.get(x.group(2), 0) + float(x.group(1)) / 100
    c['Ti'] = 1 - sum(c.values()); return c
for m in J['materials']:
    if m['src'] != 'mil': continue
    nc = name_comp(m['name'])
    if nc is None and 'Commercially Pure Titanium' in m['name']: nc = {'Ti': 1.0}
    if nc is not None:
        for e in nc: chk(m['id'], 'comp', e, m.get('comp', {}).get(e), nc[e], 1e-6)
        chk_lca(m, nc)
    elif 'co2' in m['props']:
        b = m.get('base'); sec = m['id'][4:]
        allowed = (m['family'] in ('al', 'mg') and b == {'al': 'Al', 'mg': 'Mg'}[m['family']]) or (sec.startswith(('2.2', '2.3')) and b == 'Fe') or (m['family'] == 'be' and b == 'Be' and sec.startswith('7.2'))
        if not allowed: bad.append(f"{m['id']} co2: base-metal estimate not allowed for this table")
        else: chk_lca(m, {b: 1.0})
    else: chk_lca(m, None)

# ---------------------------------------------------------------- woods (word boxes of the chapter PDF)
n_w = 0
if any(m['family'] == 'wood' for m in J['materials']):
    WB = pages_bbox(ROOT / J['meta']['sources']['wood']['file'])
    want = {}
    for p in sorted(WB):
        rs = rows_of(WB[p])
        if not any(compact(r['w']).startswith('Table5–3a.') for r in rs): continue
        hs = sorted(w[3] - w[1] for w in WB[p]); med = hs[len(hs) // 2]
        on = False; group = None; pend = None
        # left margin of the species column: the leftmost word of any row that carries a moisture-content cell
        left = min(r['w'][0][0] for r in rs if any(w[4] == 'Green' for w in r['w']) and len(r['w']) > 8)
        for r in rs:
            c = compact(r['w'])
            if c.startswith('Table5–3a.'): on = True; continue
            if not on: continue
            ws = [w for w in r['w'] if (w[3] - w[1]) > 0.8 * med]           # drop superscript footnote marks
            if not ws: continue
            toks = [w[4] for w in ws]
            if toks[0] in ('Hardwoods', 'Softwoods'): group = None; continue
            if 'Results' in toks and 'tests' in toks: on = False; continue
            mc = next((i for i, t in enumerate(toks) if t in ('Green', '12%') and i + 1 < len(toks) and re.fullmatch(r'\d\.\d\d', toks[i + 1])), None)
            if mc is None:
                if len(toks) <= 4 and not any(ch.isdigit() for ch in c) and left is not None and abs(ws[0][0] - left) < 60 and c not in ('names',):
                    group = ' '.join(toks).replace('—con.', '')
                continue
            vals = toks[mc + 1:]
            if DEBUG == 'wood': print(p, repr(group), round(ws[0][0], 1), left, toks[:mc + 2])
            if len(vals) != 10: continue
            if toks[mc] == 'Green':
                nm = ' '.join(toks[:mc])
                ind = ws[0][0] - left > 2.0
                pend = (f'{group}, {nm}' if ind and group else nm) if nm else None
                if nm and not ind: group = None
                continue
            if pend is None: continue
            f = lambda x: None if x == '—' else float(x.replace(',', ''))
            if None not in (f(vals[0]), f(vals[1]), f(vals[2]), f(vals[5])): want[pend] = (f(vals[0]), f(vals[1]), f(vals[2]), f(vals[5]), p)
            pend = None
    got = {m['name']: m for m in J['materials'] if m['family'] == 'wood'}
    if set(got) != set(want): bad.append(f'wood names differ: only in file {sorted(set(got) - set(want))[:8]}, only in raw {sorted(set(want) - set(got))[:8]}')
    for nm in set(got) & set(want):
        m = got[nm]; sg, mor, moe, cp, pg = want[nm]; pr = m['props']
        chk(m['id'], 'rho', 'orig', pr['rho']['orig']['v'], sg, 1e-12); chk(m['id'], 'rho', 'v', pr['rho']['v'], sg * 1.12)
        chk(m['id'], 'E', 'v', pr['E']['v'], moe / 1000); chk(m['id'], 'sy', 'v', pr['sy']['v'], cp / 1000); chk(m['id'], 'mor', 'v', pr['mor']['v'], mor / 1000)
        chk(m['id'], 'rho', 'page', int(re.search(r'PDF p\. (\d+)', pr['rho']['loc']).group(1)), pg)
        n_w += 1

# ---------------------------------------------------------------- technical ceramics: the two J. Res. NIST evaluations (word boxes)
n_ox = n_tb = 0
def done_props(mid, seen):
    extra = set(M[mid]['props']) - seen
    if extra: bad.append(f'{mid}: properties not re-derived {sorted(extra)}')
def page_of(loc): return int(re.search(r'PDF p\. (\d+)', loc).group(1))
ox = [m for m in J['materials'] if m['id'].startswith('ox:')]
if ox:
    OB = pages_bbox(ROOT / J['meta']['sources']['nistox']['file'])
    isn = lambda t: re.fullmatch(r'\d+(\.\d+)?', t) is not None
    want = {}
    for pg, words in OB.items():
        hs = sorted(w[3] - w[1] for w in words); med = hs[len(hs) // 2]
        # superscript footnote letters sit between two printed lines and would pull a line apart: leave them out before grouping
        for r in rows_of([w for w in words if not ((w[3] - w[1]) < 0.8 * med and re.fullmatch(r'[a-o](,[a-o])*', w[4]))]):
            ws = r['w']; toks = [w[4] for w in ws]
            if toks.count('to') != 2 or len(toks) < 13: continue
            i1 = toks.index('to')                      # "<T lo> to <T hi>  <phi lo> to <phi hi>  E0 a n B0 b m"
            tail = toks[i1 + 2:]
            if len(tail) != 9 or tail[1] != 'to': continue
            head = ws[:i1 - 1]                         # formula pieces, Mr, rho_theo
            if len(head) < 3 or not isn(head[-1][4]) or not isn(head[-2][4]): continue            # doped HfO2 / ZrO2 rows: "See ... n/a"
            # formula: subscripts are separate small words; a footnote letter is glued to the last subscript and raises its box
            f = ''
            for w in head[:-2]:
                t = w[4]
                if (w[3] - w[1]) > 1.25 * med and re.fullmatch(r'\d+(\.\d+)?[a-o](,[a-o])*', t): t = re.match(r'[\d.]+', t).group(0)
                f += t
            want[f] = dict(pg=pg, rho=float(head[-1][4]), E0=tail[3], a=tail[4], n=tail[5], B0=tail[6])
    got = {m['id'][3:]: m for m in ox}
    exp = {f for f, d in want.items() if '{' not in d['E0']}
    if set(got) != exp: bad.append(f'oxide rows differ: only in file {sorted(set(got) - exp)}, only in raw {sorted(exp - set(got))}')
    for f in set(got) & exp:
        m, d = got[f], want[f]; pr = m['props']
        chk(m['id'], 'rho', 'v', pr['rho']['v'], d['rho'], 1e-12); chk(m['id'], 'E', 'v', pr['E']['v'], float(d['E0']), 1e-12)
        chk(m['id'], 'E', 'fit_a', pr['E']['fit_a'], float(d['a']), 1e-12); chk(m['id'], 'E', 'fit_n', pr['E']['fit_n'], float(d['n']), 1e-12)
        chk(m['id'], 'rho', 'page', page_of(pr['rho']['loc']), d['pg']); chk(m['id'], 'E', 'page', page_of(pr['E']['loc']), d['pg'])
        if '{' in d['B0']:
            if 'G' in pr: bad.append(f"{m['id']} G: derived although B0 is an approximate (braced) value")
        else:
            e0, b0 = float(d['E0']), float(d['B0'])
            chk(m['id'], 'G', 'v', pr.get('G', {}).get('v'), 3.0 * b0 * e0 / (9.0 * b0 - e0))
            if pr.get('G', {}).get('basis') != 'estimate': bad.append(f"{m['id']} G: a derived value must be labelled estimate")
        if set(pr) - {'rho', 'E', 'G'}: bad.append(f"{m['id']}: unexpected property {sorted(set(pr) - {'rho', 'E', 'G'})}")
        if m['family'] != 'ceramic' or 'sy' in pr: bad.append(f"{m['id']}: family / yield strength on a ceramic")
        n_ox += 1
tb = M.get('cer:TiB2')
if tb:
    TBB = pages_bbox(ROOT / J['meta']['sources']['nisttib2']['file'])
    LAB = dict(rho=('Density', 1.0), E=('Elasticmodulus', 1.0), G=('Shearmodulus', 1.0), mor=('Flexuralstrength', 1.0), sc=('Compressivestrength', 1000.0), kic=('Fracturetoughness', 1.0), kappa=('Thermalconductivity', 1.0))
    for pg, words in TBB.items():
        rs = rows_of(words)
        hdr = next((r for r in rs if r['w'][0][4] == 'Property' and any(w[4] == '500' for w in r['w'])), None)
        if hdr is None: continue
        x20 = next((w[0] + w[2]) / 2 for w in hdr['w'] if w[4] == '20'); x500 = next((w[0] + w[2]) / 2 for w in hdr['w'] if w[4] == '500')
        for key, (lab, k) in LAB.items():
            r = next(r for r in rs if r['y0'] > hdr['y0'] and compact(r['w']).startswith(lab))
            # the value printed under the "20" column head: the number whose centre is nearest to it, and nearer than to the "500" head
            c = [w for w in r['w'] if re.fullmatch(r'\d+(\.\d+)?', w[4]) and abs((w[0] + w[2]) / 2 - x20) < abs((w[0] + w[2]) / 2 - x500) and abs((w[0] + w[2]) / 2 - x20) < 30]
            if len(c) != 1: bad.append(f'cer:TiB2 {key}: {len(c)} candidates under the 20 °C column'); continue
            v = float(c[0][4]); p = tb['props'].get(key, {})
            chk('cer:TiB2', key, 'v', p.get('v'), v * k, 1e-9); chk('cer:TiB2', key, 'page', page_of(p.get('loc', 'PDF p. 0')), pg)
            if k != 1.0: chk('cer:TiB2', key, 'orig', p.get('orig', {}).get('v'), v, 1e-12)
            last = r['w'][-1][4]
            chk('cer:TiB2', key, 'ur_pct', p.get('ur_pct'), float(last) if re.fullmatch(r'\d+(\.\d+)?', last) else None)
        cap = compact([w for r in rs if r['y1'] < hdr['y0'] and r['y0'] > hdr['y0'] - 60 for w in r['w']])
        if DEBUG == 'tib2': print(cap)
        cm = re.search(r'massfractionofTiB2?\D(\d+)%,\D*=\((\d\.\d)\D(\d\.\d)\)g/cm3andg=\((\d)\D(\d)\)', cap)
        want_c = f'polycrystalline, mass fraction TiB2 ≥ {cm.group(1)} %, density ({cm.group(2)} ± {cm.group(3)}) g/cm³, mean grain size ({cm.group(4)} ± {cm.group(5)}) µm' if cm else None
        chk('cer:TiB2', 'cond', '0', tb['cond'][0], want_c)
        if set(tb['props']) != set(LAB) or 'sy' in tb['props'] or tb['family'] != 'ceramic': bad.append('cer:TiB2: property set / family')
        n_tb += 1
    if n_tb != 1: bad.append('cer:TiB2: Table 1 not found exactly once')

# ---------------------------------------------------------------- float glasses, ARL-TR-8187 Table 1 (word boxes; columns by position under the glass names)
n_gl = 0
if any(i.startswith('glass:') for i in M):
    GB = pages_bbox(ROOT / J['meta']['sources']['arlglass']['file'])
    if not any(compact(r['w']) == 'Approvedforpublicrelease;distributionisunlimited.' for r in rows_of(GB[1])): bad.append('arlglass: distribution statement not on the cover')
    alltxt = ' '.join(w[4] for p in sorted(GB) for r in rows_of(GB[p]) for w in r['w'])
    if 'strength values of 249 ± 58 MPa for air' not in alltxt: bad.append('arlglass: the MPa sentence that settles the unit of the strength rows was not found')
    for pg, words in GB.items():
        rs = rows_of(words)
        hd = next((r for r in rs if r['w'][0][4] == 'Property' and len(r['w']) == 4), None)
        if hd is None: continue
        cx = {w[4]: (w[0] + w[2]) / 2 for w in hd['w'][1:]}
        def cells(r):
            out = {n: [] for n in cx}
            for w in r['w']:
                t = w[4].strip('()')
                if (w[0] + w[2]) / 2 < min(cx.values()) - 50: continue          # the label column (its "3" of g/cm3 is not a value)
                if re.fullmatch(r'\d+(\.\d+)?', t): out[min(cx, key=lambda n: abs(cx[n] - (w[0] + w[2]) / 2))].append(float(t))
            return out
        body = [r for r in rs if r['y0'] > hd['y0']]
        find = lambda lab, start=0: next(i for i, r in enumerate(body) if i >= start and compact(r['w']).startswith(lab))
        iq = find('EquibiaxialStrength')
        if '(GPa)' not in compact(body[iq]['w']): bad.append('arlglass: strength heading')
        R = dict(rho=cells(body[find('Density')]), G=cells(body[find('Shearmodulus')]), E=cells(body[find('Young')]), tin=cells(body[find('Tin', iq)]), air=cells(body[find('Air', iq)]), kic=cells(body[find('SEPBK')]))
        for nm in cx:
            mid = 'glass:' + nm
            if mid not in M: bad.append(f'{mid}: not in the file'); continue
            pr = M[mid]['props']
            for k in ('rho', 'E', 'G', 'kic'):
                v = R[k][nm]
                if len(v) != (3 if k == 'kic' else 2): bad.append(f'{mid} {k}: cell not read'); continue
                chk(mid, k, 'v', pr[k].get('v'), v[0], 1e-12); chk(mid, k, 'err', pr[k].get('err'), v[1], 1e-12); chk(mid, k, 'page', page_of(pr[k]['loc']), pg)
                if k == 'kic': chk(mid, k, 'n', pr[k].get('n'), int(v[2]))
            t, a = R['tin'][nm], R['air'][nm]
            if len(t) != 3 or len(a) != 3: bad.append(f'{mid} mor: cells not read'); continue
            chk(mid, 'mor', 'lo', pr['mor'].get('lo'), min(t[0], a[0]), 1e-12); chk(mid, 'mor', 'hi', pr['mor'].get('hi'), max(t[0], a[0]), 1e-12)
            for side, v in (('tin', t), ('air', a)):
                chk(mid, 'mor', side, [pr['mor'][side]['v'], pr['mor'][side]['sd'], pr['mor'][side]['n']], [v[0], v[1], int(v[2])])
                if f'{v[0]:g} ± {v[1]:g} MPa (n = {int(v[2])})' not in pr['mor']['note']: bad.append(f'{mid} mor: note does not carry the {side}-side value')
            done_props(mid, {'rho', 'E', 'G', 'kic', 'mor'})
            if M[mid]['family'] != 'ceramic' or not M[mid]['name'].endswith(nm): bad.append(f'{mid}: family / name')
            n_gl += 1
    if n_gl != sum(i.startswith('glass:') for i in M): bad.append('glass: material set differs')

# ---------------------------------------------------------------- polymers: JATS XML read with ElementTree (the builder uses regular expressions)
n_pol = 0
def et_tables(key):
    root = ET.parse(ROOT / J['meta']['sources'][key]['file']).getroot()
    txt = lambda e: ' '.join(''.join(e.itertext()).split())
    out = {}
    for tw in root.iter('table-wrap'):
        out[txt(tw.find('label'))] = dict(rows=[[txt(c) for c in tr if c.tag in ('td', 'th')] for tr in tw.iter('tr')], cap=txt(tw.find('caption')) if tw.find('caption') is not None else '')
    lic = ' '.join(txt(e) for e in root.iter('license'))
    if 'creativecommons.org/licenses/by/4.0' not in lic and 'Creative Commons Attribution (CC BY) license' not in lic: bad.append(f'{key}: no CC BY licence statement in the file')
    return out, ' '.join(txt(e) for e in root.iter('p'))
def split_pm(t):
    """'3.53 ± 0.08' -> (3.53, 0.08); '54' -> (54.0, None); anything else (including '~0.08', '-', 'n.m.') -> None"""
    a = t.split('±')
    try: return (float(a[0]), float(a[1]) if len(a) == 2 else None) if len(a) <= 2 else None
    except ValueError: return None
def chk_meas(mid, key, got, val, k=1.0, src=None):
    if got is None: bad.append(f'{mid} {key}: missing in file'); return
    chk(mid, key, 'v', got.get('v'), val[0] * k); chk(mid, key, 'err', got.get('err'), val[1] * k if val[1] is not None else None)
    if k != 1.0: chk(mid, key, 'orig', got.get('orig', {}).get('v'), val[0], 1e-12)
    if got.get('basis') != 'measured' or got.get('src') != src: bad.append(f'{mid} {key}: basis / src')
if any(i.startswith('polcern:') for i in M):
    T, body = et_tables('polcern')
    t1, t2 = T['Table 1']['rows'], T['Table 2']['rows']
    col = {h: i for i, h in enumerate(t1[0])}
    rt = {}; block = None
    for r in t2[1:]:
        ne = [c for c in r if c]
        if len(ne) == 1: block = ne[0]; continue
        if block == 'RT': rt[''.join(r[0].split())] = r
    exp = set()
    for r in t1[2:]:
        key = ''.join(r[0].split()); mid = 'polcern:' + key
        vals = {k: split_pm(r[col[h]]) for k, h in (('rho', 'ρ (g/cm3)'), ('E', 'E (GPa)'), ('sy', 'σy (MPa)'), ('uts', 'σM (MPa)'))}
        vals = {k: v for k, v in vals.items() if v}
        q = rt.get(key)
        if q and split_pm(q[2]) and '#' not in q[-1]: vals['kic'] = split_pm(q[2])
        if len(vals) < 2:
            if mid in M: bad.append(f'{mid}: fewer than two values in the source')
            continue
        exp.add(mid)
        if mid not in M: bad.append(f'{mid}: in the source, not in the file'); continue
        for k, v in vals.items(): chk_meas(mid, k, M[mid]['props'].get(k), v, src='polcern')
        done_props(mid, set(vals))
        plate = 'extruded' if r[0] in ('PMMA', 'PC') else 'vacuum-impregnated casting'
        if plate not in M[mid]['cond'][1]: bad.append(f'{mid}: plate type')
        fl = M[mid].get('flags', [])
        s1, s2 = split_pm(r[col['σy (MPa)']]), split_pm(q[1]) if q else None
        if bool(s1 and s2 and s1[0] != s2[0]) != bool(fl): bad.append(f'{mid}: yield-stress flag')
        n_pol += 1
    if exp != {i for i in M if i.startswith('polcern:')}: bad.append('polcern: material set differs')
    if 'PMMA) and polycarbonate (PC) samples were cut out of the 4 mm-thick extruded plates' not in body or 'do not fulfil plane-strain conditions' not in T['Table 2']['cap'] or '23 °C' not in T['Table 1']['cap']: bad.append('polcern: conditions not found in the text')
if any(i.startswith('polscr:') for i in M):
    T, body = et_tables('polscr'); t1 = T['Table 1']['rows']
    if t1[0] != ['Thermoplastic', 'Young’s Modulus in MPa', 'Yield Stress in MPa']: bad.append('polscr: Table 1 header')
    par = lambda t: (float(t.split('(')[0]), float(t.split('(')[1].rstrip(') '))) if '(' in t else None
    exp = set()
    for r in t1[1:]:
        mid = 'polscr:' + r[0]; exp.add(mid)
        if mid not in M: bad.append(f'{mid}: not in the file'); continue
        seen = set()
        for k, c, f in (('E', 1, 0.001), ('sy', 2, 1.0)):
            v = par(r[c])
            if v: chk_meas(mid, k, M[mid]['props'].get(k), v, f, src='polscr'); seen.add(k)
        done_props(mid, seen)
        tr = M[mid]['name'][len(r[0]) + 2:-1]                       # trade name in the material name must stand next to the abbreviation in the text
        if f'{tr} ({r[0]})' not in body and not (r[0] == 'PS' and f'and {tr}.' in body): bad.append(f'{mid}: trade name {tr!r} not found in the text')
        n_pol += 1
    if exp != {i for i in M if i.startswith('polscr:')}: bad.append('polscr: material set differs')
if any(i.startswith('polth:') for i in M):
    T, body = et_tables('polth'); t3, t7, t8, t1 = T['Table 3']['rows'], T['Table 7']['rows'], T['Table 8']['rows'], T['Table 1']['rows']
    if t3[0][2] != 'Density, ρ, kg/m3' or t7[1][6] != 'Experiment' or not t7[0][3].startswith('Thermal Conductivity'): bad.append('polth: table headers')
    lam = {r[0]: r for r in t7[2:] if len(r) == 10}
    # second route for the same numbers: the summary Table 8 of the article lists density and conductivity again, one column per polymer
    s8 = {r[0]: dict(zip(t8[0][1:], r[1:])) for r in t8[1:]}
    exp = set()
    for r in t3[1:]:
        mid = 'polth:' + r[0]; exp.add(mid)
        if mid not in M: bad.append(f'{mid}: not in the file'); continue
        d, k = split_pm(r[2]), split_pm(lam[r[0]][7])
        chk_meas(mid, 'rho', M[mid]['props'].get('rho'), d, 0.001, src='polth'); chk_meas(mid, 'kappa', M[mid]['props'].get('kappa'), k, src='polth')
        chk(mid, 'rho', 'Table 8', float(s8['Density, ρ, kg/m3'][r[0]]), d[0], 1e-12); chk(mid, 'kappa', 'Table 8', float(s8['Thermal conductivity, λ, W/m∙K'][r[0]]), k[0], 1e-12)
        done_props(mid, {'rho', 'kappa'})
        ref = split_pm(lam[r[0]][8])
        if bool(ref and abs(k[0] - ref[0]) > 0.25 * ref[0]) != bool(M[mid].get('flags')): bad.append(f'{mid}: reference-value flag')
        g = next(x for x in t1[1:] if x[0] == r[0])
        if (g[3] == 'n/s') != ('grade not stated' in M[mid]['cond'][0]) or (g[3] != 'n/s' and g[3] not in M[mid]['cond'][0]): bad.append(f'{mid}: grade')
        n_pol += 1
    if exp != {i for i in M if i.startswith('polth:')}: bad.append('polth: material set differs')
    if 'room temperature (28–30 °C)' not in body: bad.append('polth: measurement temperature not found')
if 'rm8456:UHMWPE' in M:
    RB = pages_bbox(ROOT / J['meta']['sources']['rm8456']['file']); mid = 'rm8456:UHMWPE'; seen = set()
    for pg, words in RB.items():
        rs = rows_of(words)
        if not any(compact(r['w']).startswith('Table1.ReferenceValues') for r in rs): continue
        for k, lab, f in (('E', 'Young’sModulus', 0.001), ('sy', 'YieldStrength', 1.0), ('uts', 'UltimateTensileStrength', 1.0)):
            r = next(r for r in rs if compact(r['w']).startswith(lab) and r['w'][-1][4].lower() == 'mpa')
            nums = [float(w[4]) for w in r['w'] if re.fullmatch(r'\d+(\.\d+)?', w[4])]
            if len(nums) != 3 or abs(nums[2] - 2 * nums[1]) > 1e-9: bad.append(f'{mid} {k}: row not mean / u_c / U = 2 u_c'); continue
            chk_meas(mid, k, M[mid]['props'].get(k), (nums[0], nums[2]), f, src='rm8456'); chk(mid, k, 'page', page_of(M[mid]['props'][k]['loc']), pg); seen.add(k)
    done_props(mid, seen)
    if seen != {'E', 'sy', 'uts'}: bad.append(f'{mid}: Table 1 rows not all found')
    n_pol += 1
for m in J['materials']:
    if m['family'] == 'polymer' and (m['id'].split(':')[0] not in ('polcern', 'polscr', 'polth', 'rm8456') or m['src'] != m['id'].split(':')[0]): bad.append(f"{m['id']}: polymer from an unknown source")
    if m['family'] == 'ceramic' and ('sy' in m['props'] or 'uts' in m['props']): bad.append(f"{m['id']}: a brittle material must not carry a yield or tensile strength")
    if m['family'] in ('ceramic', 'polymer') and any(k in m['props'] for k in ('co2', 'ced')): bad.append(f"{m['id']}: CO2 / CED without a source")
if J['meta'].get('brittle', {}).get('families') != ['ceramic']: bad.append('meta.brittle')

# ---------------------------------------------------------------- structure
BASIS = set(J['meta']['basis'])
for m in J['materials']:
    for k, p in m['props'].items():
        if p.get('basis') not in BASIS or p.get('src') not in J['meta']['sources'] or not p.get('loc'): bad.append(f"{m['id']} {k}: basis / src / loc missing")
        if not ('v' in p or ('lo' in p and 'hi' in p)): bad.append(f"{m['id']} {k}: no value")
        if 'lo' in p and p['lo'] > p['hi']: bad.append(f"{m['id']} {k}: lo > hi")
        if k not in J['meta']['axes']: bad.append(f"{m['id']} {k}: unknown axis")
for k, a in J['meta']['axes'].items():
    if a['n'] != sum(k in m['props'] for m in J['materials']): bad.append(f'axis count {k}')
# family of every handbook material from its table number (chapter 2 steels, 3 Al, 4 Mg, 5 Ti, 6 heat-resistant Ni/Co, 7.2 Be, 7.3 Cu, 7.4 Co-base)
SEC_FAM = {'2': 'steel', '3': 'al', '4': 'mg', '5': 'ti', '6': 'ni'}
for m in J['materials']:
    if not m['id'].startswith('mil:'): continue
    sec = m['id'][4:]
    want_f = {'7.2': 'be', '7.3': 'cu', '7.4': 'ni'}.get(sec[:3]) if sec[0] == '7' else SEC_FAM.get(sec[0])
    if m['family'] != want_f: bad.append(f"{m['id']} family {m['family']} != {want_f}")
    if (m['family'] == 'be') != ('Beryllium' in m['name'] and 'Copper' not in m['name']): bad.append(f"{m['id']} beryllium family / name")
if {f['id'] for f in J['meta']['families']} - {'steel', 'al', 'ti', 'ni', 'mg', 'cu', 'be', 'wood', 'element', 'ceramic', 'polymer'}: bad.append('unknown family id')
cnt = collections.Counter(m['family'] for m in J['materials'])
if {f['id']: f['n'] for f in J['meta']['families']} != dict(cnt): bad.append('family counts')
if J['meta']['n'] != len(J['materials']) or n_mil + sum(1 for i in M if i.startswith('milk:')) + n_ti + n_w + n_el + n_ox + n_tb + n_gl + n_pol != len(M): bad.append('material count: some material was not re-derived')

res = dict(status='FAIL' if bad else 'PASS', mismatches=len(bad), values=sum(checked.values()), materials=len(M),
           by_source=dict(mil_tables=n_mil, mil_kic=n_k, tilit=n_ti, wood=n_w, element=n_el, oxide_ceramics=n_ox, tib2=n_tb, glasses=n_gl, polymers=n_pol), date=datetime.date.today().isoformat())
json.dump(res, open(ROOT / 'public/data/engmat_verify.json', 'w'), indent=1)
print(f"engmat.json: {len(M)} materials, {res['values']} comparisons against the raw files", res['by_source'])
if bad: print('FAIL', len(bad)); [print("  ", b) for b in bad[:400]]; sys.exit(1)
print('PASS: zero mismatches')
