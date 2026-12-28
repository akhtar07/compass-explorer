#!/usr/bin/env python3
"""Independent check of public/data/machine.json (built by build_machine.py).

Different route on purpose: the PDF is read with PyMuPDF (not pdftotext), page text is taken in PyMuPDF's own
reading order, and the equations are found with a hand-written character scanner (no regular expression is
shared with the builder). Checks: pinned sha256; every figure and every fitted constant; the explicit
curve -> record table against captions and engmat.json; the handbook sentences behind the alloying elements;
titanium element counts recounted from the Zenodo CSV itself; three fatigue strengths recomputed.
Run: CUDA_VISIBLE_DEVICES="" python scripts/verify_machine_data.py   (writes public/data/machine_verify.json)
"""
import csv, hashlib, json, math, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'raw/design/milhdbk5j/MIL_HDBK_5J.pdf'
D = json.load(open(ROOT / 'public/data/machine.json'))
ENG = json.load(open(ROOT / 'public/data/engmat.json'))
EM = {m['id']: m for m in ENG['materials']}
checks, fails = [], []
def ck(name, ok, detail=''):
    checks.append(dict(check=name, ok=bool(ok), detail=str(detail)[:300]))
    if not ok: fails.append(name); print('FAIL', name, detail)

ck('sha256 of MIL_HDBK_5J.pdf is the pinned one', hashlib.sha256(PDF.read_bytes()).hexdigest() == D['meta']['source']['sha256'] == 'a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c')
ck('engmat.json is the file the builder read', hashlib.sha256((ROOT / 'public/data/engmat.json').read_bytes()).hexdigest() == D['meta']['engmat_sha256'])
doc = fitz.open(PDF)
def flat(p): return ' '.join(doc[p - 1].get_text().replace('–', '-').replace('—', '-').split())

def number_at(s, i):
    """scan a non-negative decimal number starting at or after s[i] (spaces skipped); returns (value, next index) or (None, i)"""
    while i < len(s) and s[i] == ' ': i += 1
    j = i
    while j < len(s) and (s[j].isdigit() or s[j] == '.'): j += 1
    tok = s[i:j].rstrip('.')
    try: return float(tok), i + len(tok)
    except ValueError: return None, i
def scan_equations(s):
    """all 'A1 - A2 log (X - A4)' groups in s, by walking the string"""
    out, low, k = [], s.lower(), 0
    while True:
        k = low.find('log', k)
        if k < 0: break
        # the two numbers before this 'log': '... = A1 - A2 log'
        head = s[max(0, k - 24):k].rstrip()
        cut = head.rfind('=')
        k += 3
        if cut < 0 or 'nf' in head[cut:].lower(): continue
        body = head[cut + 1:]
        a1, i = number_at(body, 0)
        if a1 is None: continue
        rest = body[i:].strip()
        if not rest.startswith('-'): continue
        a2, _ = number_at(rest, 1)
        if a2 is None: continue
        tail = s[k:k + 26].replace('(', ' ').strip()
        var = 'Seq' if tail.lower().startswith('seq') else 'Smax' if tail.lower().startswith('smax') else None
        if var is None: continue
        t2 = tail[len(var):].lstrip()
        a4 = 0.0
        if t2.startswith('-'):
            v, _ = number_at(t2, 1)
            if v is not None: a4 = v
        out.append((a1, a2, a4, var))
    return out
def scan_seq(s):
    out, k = [], 0
    while True:
        k = s.find('Seq =', k)
        if k < 0: break
        t = s[k + 5:k + 40].replace(' ', ''); k += 5
        if t.startswith('Smax(1-R)'):
            v, _ = number_at(t, 9); out.append(('walker', v, None))
        elif t.startswith('Sa+'):
            c, i = number_at(t, 3); r = t[i:]
            off = number_at(r, 3)[0] if r.startswith('Sm-') else 0.0
            out.append(('sa_sm', c, off or 0.0))
    return out

n_fig = n_eq = 0
for c in D['curves']:
    n_fig += 1
    txt = flat(c['page'])
    txt = txt.replace('Kt=', 'Kt = ')
    i = max(txt.find(f"Figure {c['fig']}. Best-fit"), txt.find(f"Figure {c['fig'].replace('(', ' (')} Best-fit"))
    if i < 0: ck(f"figure {c['fig']} is on PDF page {c['page']}", False); continue
    blk = txt[i:]
    if 'Correlative Information' not in blk: blk += ' ' + flat(c['page'] + 1)
    cap_words = c['caption'].replace(' °F', '(F').split()[:6]
    ck(f"caption {c['fig']}", ''.join(ch for ch in ''.join(cap_words).lower() if ch.isalnum()) in ''.join(ch for ch in blk[:400].lower() if ch.isalnum()), blk[:120])
    got = scan_equations(blk)
    want = [(e['A1'], e['A2'], e['A4'], e['var']) for e in c['eqs']]
    n_eq += bool(want)
    ck(f"equations {c['fig']}", sorted(got) == sorted(want), f'pdf {got} json {want}')
    gs = scan_seq(blk)
    ws = [(e['seq']['type'], e['seq'].get('A3', e['seq'].get('c')), e['seq'].get('off')) for e in c['eqs'] if e['seq']]
    ck(f"Seq definition {c['fig']}", sorted(map(str, gs)) == sorted(map(str, ws)), f'pdf {gs} json {ws}')
    capt = blk[:blk.find('Correlative')] if 'Correlative' in blk[:500] else blk[:300]
    k = capt.find('Kt = ')
    if k >= 0: ck(f"Kt {c['fig']}", c['kt'] == number_at(capt, k + 5)[0], capt)
    else: ck(f"Kt {c['fig']}", c['kt'] == (1.0 if 'unnotched' in capt.lower() else None), capt)
ck('166 figures, 166 with an equation', n_fig == 166 == D['meta']['n_figures'] and n_eq == 166 == D['meta']['n_with_equation'], (n_fig, n_eq))
# no S/N figure of the handbook is missing: count captions by scanning every page
caps = sum(1 for p in range(len(doc)) for ln in doc[p].get_text().split('\n') if ln.strip().startswith('Figure ') and 'Best-fit S/N' in ln and not ln.strip().startswith('Figure X'))
ck('caption count from an independent scan of all pages (the chapter 9 template figure excluded)', caps == 166, caps)

squash = lambda s: ''.join(ch for ch in s.lower() if ch.isalnum())
CB = {c['fig']: c for c in D['curves']}
used = {}
for r in D['map']:
    c = CB[r['fig']]
    ck(f"map {r['fig']}: unnotched, room temperature, evaluable", c['kt'] == 1.0 and c['temp'] == 'RT' and any(e['usable'] for e in c['eqs']))
    ck(f"map {r['fig']}: alloy and temper are in the caption", squash(r['alloy']) in squash(c['caption']) and squash(r['temper']) in squash(c['caption']), c['caption'])
    for i in r['ids']:
        m = EM.get(i)
        ck(f"map {r['fig']} -> {i}: record exists with yield and tensile strength", m is not None and 'sy' in m['props'] and 'uts' in m['props'])
        if not m: continue
        ck(f"map {r['fig']} -> {i}: alloy in the record name", squash(r['alloy']) in squash(m['name']) or (r['alloy'] == '4130' and 'AISI 4130' in flat(int(m['props']['uts']['loc'].split('PDF p. ')[1]))), m['name'])
        ck(f"map {r['fig']} -> {i}: every condition of the record is listed in the row", all(t in r['record_tempers'] for t in m['cond']), m['cond'])
        fam = squash(r['temper'])[:2] if r['temper'][0] == 'T' and r['temper'][1:2].isdigit() else squash(r['temper']).replace('duplex', '')[:6]
        ck(f"map {r['fig']} -> {i}: record conditions are the same temper family as the curve", all(fam in squash(t) for t in m['cond']), (r['temper'], m['cond']))
        ck(f"map {r['fig']} -> {i}: same chapter section", r['fig'].split('.')[:3] == i.split(':')[1].split('.')[:3], '')
        used.setdefault(i, []).append(r['fig'])
ck('by_id equals the table', used == D['by_id'])
ck('no elevated-temperature or notched curve is mapped', all(CB[f]['temp'] == 'RT' and CB[f]['kt'] == 1.0 for fs in D['by_id'].values() for f in fs))

# alloying: every quoted sentence is on its page; titanium counts from the Zenodo CSV
for b, a in D['alloying'].items():
    for ev in a['evidence']:
        if ev['covers'].startswith('Table 3.1'):     # a table row: the group code and the element words share one printed row (words grouped by their y coordinate)
            rows_ = {}
            for w in doc[ev['page'] - 1].get_text('words'): rows_.setdefault(round(w[1] / 4), []).append(w[4])
            code, words = ev['quote'].split()[0], ev['quote'].split()[1:]
            ck(f"alloying {b}: Table 3.1 row {code}", any(code in r and all(x in r for x in words) for r in rows_.values()), ev['quote'])
        else: ck(f"alloying {b}: quote on PDF p. {ev['page']}", squash(ev['quote']) in squash(flat(ev['page'])), ev['quote'])
NAMES = dict(Al='aluminum', Cu='copper', Mn='manganese', Si='silicon', Mg='magnesium', Zn='zinc', Ni='nickel', Cr='chromium', Mo='molybdenum', V='vanadium', B='boron', Co='cobalt', Fe='iron', Ti='titanium', Be='beryllium', Zr='zirconium', Pb='lead', Li='lithium')
for b, a in D['alloying'].items():
    for el, evs in a['elements'].items():
        for k in evs:
            if k == 'comp': continue
            q = a['evidence'][k]['quote']
            ck(f"alloying {b}-{el}: element is named in its evidence", NAMES.get(el, '?') in q.lower() or f'-{el}' in q or f'{el}-' in q, q)
rows = list(csv.DictReader(open(ROOT / 'raw/design/zenodo_ti/dax-ti-static.csv')))
cnt = {}
for r in rows:
    f, i = r['formula'], 0
    while i < len(f):
        if f[i].isupper():
            j = i + 1
            while j < len(f) and f[j].islower(): j += 1
            if f[i:j] != 'Ti': cnt[f[i:j]] = cnt.get(f[i:j], 0) + 1
            i = j
        else: i += 1
ck('titanium: literature counts per element equal a recount from the Zenodo CSV', {k: v['n_lit'] for k, v in D['alloying']['Ti']['comp'].items() if v['n_lit']} == cnt, cnt)

# three fatigue strengths at 1e7 cycles, R = -1 (ksi), recomputed from the stored constants
def smax(fig, N, R):
    e = CB[fig]['eqs'][0]; seq = e['A4'] + 10 ** ((e['A1'] - math.log10(N)) / e['A2'])
    return seq / (1 - R) ** e['seq']['A3']
for fig, want in (('2.3.1.3.8(a)', 47.4), ('3.2.3.1.8(a)', 23.2), ('3.7.6.1.8(a)', 24.7)):
    ck(f'{fig}: Smax at 1e7 cycles, R = -1', abs(smax(fig, 1e7, -1) - want) < 0.06, smax(fig, 1e7, -1))
e = CB['2.3.1.3.8(a)']['eqs'][0]
ck('round trip: life at the 1e7 strength is 1e7', abs(e['A1'] - e['A2'] * math.log10(smax('2.3.1.3.8(a)', 1e7, -1) * 2 ** e['seq']['A3'] - e['A4']) - 7) < 1e-9)

json.dump(dict(status='PASS' if not fails else 'FAIL', mismatches=len(fails), date=__import__('datetime').date.today().isoformat(), ok=not fails, n_checks=len(checks), n_fail=len(fails), failed=fails, tool=f'PyMuPDF {fitz.__doc__.split()[1] if fitz.__doc__ else ""}', checks=[c for c in checks if not c['ok']] or 'all passed'),
          open(ROOT / 'public/data/machine_verify.json', 'w'), indent=1)
print(f"verify_machine_data: {len(checks) - len(fails)}/{len(checks)} checks passed")
print('PASS' if not fails else 'FAIL'); sys.exit(1 if fails else 0)
