#!/usr/bin/env python3
"""Builds public/data/machine.json: the data behind the Machine elements page.

1. Fatigue: every "Best-fit S/N curves" figure of MIL-HDBK-5J and the fitted equation printed in its
   "Correlative Information" block (Log Nf = A1 - A2 log (Seq - A4), Seq = Smax (1-R)^A3, stress in ksi),
   read from the text layer of the pinned PDF (pdftotext -layout). No S-N point is read off a plot.
2. An EXPLICIT table (MAP below) that ties a curve to engmat.json records: alloy, temper, product form, each
   checked against the figure caption and the record. A curve is never attached by name similarity.
3. Alloying elements per base metal, each from a sentence or table of the pinned handbook (the sentence is
   asserted to be on the stated page) or, for titanium, counted from the compositions in engmat.json.

Run: CUDA_VISIBLE_DEVICES="" python scripts/build_machine.py      Verify: python scripts/verify_machine_data.py
The verifier re-reads the PDF with a different library (PyMuPDF) and a different parser.
"""
import hashlib, json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'raw/design/milhdbk5j/MIL_HDBK_5J.pdf'
SHA = 'a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c'
URL = 'https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/download.php?spec=MIL_HDBK_5J.139.pdf'
ENG = ROOT / 'public/data/engmat.json'
OUT = ROOT / 'public/data/machine.json'
KSI = 6.894757

assert hashlib.sha256(PDF.read_bytes()).hexdigest() == SHA, 'sha256 mismatch: MIL_HDBK_5J.pdf'
TXT = subprocess.run(['pdftotext', '-layout', str(PDF), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
PAGES = TXT.split('\f')
eng = json.load(open(ENG))
EM = {m['id']: m for m in eng['materials']}

# ---------------------------------------------------------------- 1. S/N equations
CAP = re.compile(r'^\s*Figure\s+(\d+(?:\.\d+)+)\s?\(?([a-z]\d*)?\)?\.?\s+(Best-fit S/N.*)$')   # two captions are printed 'Figure 5.4.3.1.8 (a) Best-fit' (no full stop)
NUM = r'(\d+\.?\d*|\.\d+)'
DASH = r'[-–—]'
LOGNF = re.compile(r'Log\s*\(?\s*Nf\s*\)?\s*=')
LOG = re.compile(r'(?:Log\s*\(?\s*Nf\s*\)?\s*)?=\s*' + NUM + r'\s*' + DASH + r'\s*' + NUM + r'\s*[Ll]og\s*\(?\s*(Seq|Smax)\s*(?:' + DASH + r'\s*' + NUM + r')?\s*\)?')
SEQW = re.compile(r'Seq\s*=\s*Smax\s*\(\s*1\s*' + DASH + r'\s*R\s*\)\s*' + NUM + '?')
SEQA = re.compile(r'Seq\s*=\s*Sa\s*\+\s*' + NUM + r'\s*Sm(?:\s*' + DASH + r'\s*' + NUM + ')?')
SGN = r'([-+–]?\s?\d+\.?\d*)'
RANGE = re.compile(r'(?:stress ratios? of|R values between)\s*' + SGN + r'\s*(?:to|and)\s*' + SGN)
RONE = re.compile(r'(?:stress ratio of|R\s*=)\s*' + SGN)
SM = re.compile(r'Sm\s*=\s*' + NUM)
fl = lambda s: float(s.replace('–', '-').replace(' ', ''))

def right_of(line, col):   # the text of a two-column line from the column where the equation column starts
    return line

curves = []
for pi, pg in enumerate(PAGES, 1):
    L = pg.split('\n')
    for i, l in enumerate(L):
        m = CAP.match(l)
        if not m: continue
        cap = m.group(3).strip(); j = i + 1
        while j < len(L) and L[j].strip() and not L[j].strip().startswith('Correlative'):
            cap += ' ' + L[j].strip(); j += 1
        cap = re.sub(r'\s+', ' ', cap).replace('(F', ' °F')
        fig = f'{m.group(1)}({m.group(2)})' if m.group(2) else m.group(1)
        blk = L[i:]; page_blk = pi
        if not any('Correlative Information' in x for x in blk) and pi < len(PAGES):
            blk = blk + PAGES[pi].split('\n'); page_blk = pi + 1
        eqs, cond = [], None
        for x in blk[1:]:
            mr = RANGE.search(x)
            if mr: cond = dict(r_lo=fl(mr.group(1)), r_hi=fl(mr.group(2)))
            elif re.search(r'stress ratio of', x):
                mo = RONE.search(x); cond = dict(r_lo=fl(mo.group(1)), r_hi=fl(mo.group(1)))
            ml = LOG.search(x) if (LOGNF.search(x) or (eqs and re.match(r'^\s*=\s*\d', x[x.find('='):] if '=' in x else '') and 'og' in x and 'Smax' in x and 'Std' not in x and 'Seq =' not in x)) else None
            if ml:
                e = dict(A1=float(ml.group(1)), A2=float(ml.group(2)), A4=float(ml.group(4) or 0), var=ml.group(3), seq=None, raw=re.sub(r'\s+', ' ', x[ml.start():].strip())[:60])
                tail = x[ml.end():]
                if re.match(r'\s*/\s*t', tail): e['a4_per_t'] = True      # Fig. 3.7.4.2.8(c): 'log ( Seq - 60 / t )', the constant depends on plate thickness
                mo, ms = re.search(r'R\s*=\s*' + SGN, tail), SM.search(tail)
                if mo: e.update(r_lo=fl(mo.group(1)), r_hi=fl(mo.group(1)))
                elif ms: e['sm_ksi'] = float(ms.group(1))
                elif cond: e.update(cond); cond = None
                eqs.append(e)
            mw, ma = SEQW.search(x), SEQA.search(x)
            if (mw or ma) and eqs and eqs[-1]['seq'] is None:
                if mw: eqs[-1]['seq'] = dict(type='walker', A3=float(mw.group(1)) if mw.group(1) else None)
                else: eqs[-1]['seq'] = dict(type='sa_sm', c=float(ma.group(1)), off=float(ma.group(2) or 0))
        for e in eqs:   # can the equation be evaluated without reading the plot?
            s = e['seq']
            if e.get('a4_per_t'): ok, why = False, 'the constant A4 is printed as 60/t (depends on thickness)'
            elif e['var'] == 'Seq': ok, why = (s is not None and (s['type'] == 'sa_sm' or s['A3'] is not None)), 'no complete Seq definition in the text layer'
            elif s is not None: ok, why = False, 'printed with Smax and a Seq definition: ambiguous'
            elif e.get('sm_ksi') == 0: ok, why = True, ''; e.update(r_lo=-1.0, r_hi=-1.0)
            elif 'sm_ksi' in e: ok, why = False, 'fitted at one non-zero mean stress'
            else: ok, why = ('r_lo' in e and e['r_lo'] == e['r_hi']), 'the stress ratio of the tests is only in the plot legend'
            e['usable'] = bool(ok)
            if not ok: e['why'] = why
        text = '\n'.join(blk)
        kt = re.search(r'Kt\s*=\s*([\d.]+)', cap)
        kt = float(kt.group(1)) if kt else (1.0 if re.search(r'\bunnotched', cap, re.I) else None)
        tF = re.search(r'at (\d+)(?: °F)?(?: and (\d+))? °F', cap)
        tus = re.search(r'TUS, ksi[^\n]*\n[^\n\d]*?(\d+\.?\d*)(?:\s*-\s*(\d+\.?\d*))?', text)
        prod = re.search(r'Product Forms?:\s*(.*?)(?:\s{3,}|$)', text, re.M)
        leg = None
        mleg = re.search(r'Stress Ratio\s*\n((?:[^\n]*\n){1,9})', pg)
        if mleg:
            vals = [fl(v) for ln in mleg.group(1).split('\n') for v in re.findall(r'(?<![\d.])(' + DASH + r'?\s?\d\.\d{2,3})\s*$', ln)]
            vals = [v for v in vals if -1.0 <= v < 1.0]
            leg = sorted(set(vals)) if vals else None
        ss = re.findall(r'Sample Size\s*[=:]\s*(\d+)', text)
        curves.append(dict(fig=fig, page=pi, caption=cap, kt=kt, temp=('RT' if not tF else f'{tF.group(1)} °F'), loading=(re.search(r'Loading\s*' + DASH + r'\s*([A-Za-z]+)', text) or [None, None])[1],
                           product=(prod.group(1).strip().rstrip(',') if prod and prod.group(1).strip() else None), tus_ksi=([float(tus.group(1)), float(tus.group(2) or tus.group(1))] if tus else None),
                           r_legend_partial=leg, n=(int(ss[0]) if ss else None), eqs=eqs))
n_eq = sum(1 for c in curves if c['eqs'])
assert len(curves) == 166 and n_eq == 166, (len(curves), n_eq)   # the template figure 'X.X.X.X.X(a)' of chapter 9 is not a data figure and is not matched

# ---------------------------------------------------------------- 2. explicit curve -> record table
# (figure, engmat ids, alloy as in caption, temper as in caption, temper(s) as in the record's condition list, product form as in the
#  caption or Product Form line, product form as in the record name, note). Only room-temperature, unnotched curves whose equation can
#  be evaluated from the text are mapped, and only to a record whose conditions are that temper family alone.
MAP = [
    ('2.3.1.2.8(a)', ['mil:2.3.1.0(c1)', 'mil:2.3.1.0(g1)'], '4130', 'normalized', ['Normalized and tempered, stress relieved'], 'sheet', None,
     'record is the handbook table for AISI 4130, 4135 and 8630 at one strength level (the 4130 columns are sheet); the curve is 4130 sheet, normalized, and the table says normalized and tempered, stress relieved'),
    ('2.6.8.1.8(a)', ['mil:2.6.8.0(b)'], 'PH15-7Mo', 'TH1050', ['TH1050'], 'sheet', 'Sheet', ''),
    ('3.2.1.1.8(a)', ['mil:3.2.1.0(d)', 'mil:3.2.1.0(e)', 'mil:3.2.1.0(f)', 'mil:3.2.1.0(g)'], '2014', 'T6', ['T6 and T651', 'T62', 'T6', 'T652', 'T6, T6510, and T6511'], 'wrought products', None,
     'curve pools drawn rod, rolled bar and rod, extruded rod and bar, hand forging and die forging; records are the T6-family tables of those forms'),
    ('3.2.3.1.8(a)', ['mil:3.2.3.0(i2)'], '2024', 'T4', ['T4', 'T42'], 'wrought products', 'Bar and Rod', 'curve pools rolled bar, drawn rod, extruded rod and bar; record also lists T42'),
    ('3.2.3.1.8(e)', ['mil:3.2.3.0(b1)'], '2024', 'T3', ['T3', 'T351', 'T361'], 'sheet', 'Sheet', 'record also covers T351 plate and T361'),
    ('3.7.3.1.8(a)', ['mil:3.7.3.0(c)'], '7049', 'T73', ['T73'], 'die', 'Die Forging', 'curve pools die and hand forgings'),
    ('3.7.4.1.8(a)', ['mil:3.7.4.0(e1)'], '7050', 'T7351X', ['T73511'], 'extruded shape', 'Extrusion', ''),
    ('3.7.4.2.8(a)', ['mil:3.7.4.0(b1)'], '7050', 'T7451', ['T7451'], 'plate', 'Plate', 'longitudinal, T/2 location'),
    ('3.7.4.2.8(e)', ['mil:3.7.4.0(b1)'], '7050', 'T7451', ['T7451'], 'plate', 'Plate', 'long transverse'),
    ('3.7.4.2.8(h)', ['mil:3.7.4.0(d)'], '7050', 'T7452', ['T7452'], 'hand forgings', 'Hand Forging', 'longitudinal'),
    ('3.7.4.2.8(i)', ['mil:3.7.4.0(d)'], '7050', 'T7452', ['T7452'], 'hand forgings', 'Hand Forging', 'long and short transverse'),
    ('3.7.4.3.8(a)', ['mil:3.7.4.0(e3)'], '7050', 'T7651X', ['T76511'], 'extruded shape', 'Extrusion', ''),
    ('3.7.6.1.8(a)', ['mil:3.7.6.0(g1)'], '7075', 'T6', ['T6, T6510, T6511, and T62'], 'product forms', 'Extrusion', 'curve pools drawn and rolled rod, bar, extruded bar and rod'),
    ('3.7.6.1.8(d)', ['mil:3.7.6.0(b1)'], '7075', 'T6', ['T6 and T62', 'T651'], 'sheet', 'Sheet', ''),
    ('3.7.8.1.8(a)', ['mil:3.7.8.0(d)'], '7175', 'T73511', ['T73511'], 'extrusion', 'Extrusion', ''),
    ('3.7.10.2.8(a)', ['mil:3.7.10.0(c)'], '7475', 'T7351', ['T7351'], 'plate', 'Plate', ''),
    ('4.2.1.4.8(a)', ['mil:4.2.1.0(d)'], 'AZ31B', 'F', ['F'], 'forged', 'Forging', 'forged disk, transverse'),
    ('4.2.3.2.8(a)', ['mil:4.2.3.0(c)'], 'ZK60A', 'T5', ['T5'], 'extruded bar', 'Extrusion', ''),
    ('5.3.2.2.8(a)', ['mil:5.3.2.0(b2)'], 'Ti-8Al-1Mo-1V', 'duplex annealed', ['Duplex Annealed'], 'sheet', 'Sheet', ''),
    ('5.4.1.1.8(a)', ['mil:5.4.1.0(c1)', 'mil:5.4.1.0(c2)'], 'Ti-6Al-4V', 'annealed', ['Annealed'], 'bar', 'Bar', 'zero mean stress (R = -1) equation only'),
    ('5.4.2.1.8(a)', ['mil:5.4.2.0(d)'], 'Ti-6Al-6V-2Sn', 'annealed', ['Annealed'], 'die forging', 'Forging', 'curve pools plate and die forging'),
    ('6.3.3.1.8(a)', ['mil:6.3.3.0(c)'], 'Inconel 625', 'annealed', ['Annealed'], 'bar', 'Bar', ''),
    ('6.3.3.1.8(c)', ['mil:6.3.3.0(b)'], 'Inconel 625', 'annealed', ['Annealed'], 'sheet', 'Sheet', ''),
]
CB = {c['fig']: c for c in curves}
norm = lambda s: re.sub(r'[\s\-]+', '', s).lower()
mapping = []
for fig, ids, alloy, temper, rec_tempers, form, rec_form, note in MAP:
    c = CB[fig]
    assert c['kt'] == 1.0 and c['temp'] == 'RT', (fig, c['kt'], c['temp'])
    assert any(e['usable'] for e in c['eqs']), fig
    assert norm(alloy) in norm(c['caption']) and norm(temper) in norm(c['caption']), (fig, c['caption'])
    assert norm(form) in norm(c['caption'] + ' ' + (c['product'] or '')), (fig, form, c['caption'])
    for i in ids:
        m = EM[i]
        assert norm(alloy.replace('Inconel ', 'Inconel')) in norm(m['name']) or (alloy == '4130' and 'Low-Alloy' in m['name']), (fig, i, m['name'])
        assert m.get('cond') and all(t in rec_tempers for t in m['cond']), (fig, i, m.get('cond'))
        assert rec_form is None or rec_form.lower() in m['name'].lower(), (fig, i, m['name'])
        assert 'uts' in m['props'] and 'sy' in m['props'], (fig, i)
    mapping.append(dict(fig=fig, ids=ids, alloy=alloy, temper=temper, record_tempers=sorted({t for i in ids for t in EM[i]['cond']}), form=form, kt=1.0, note=note))
by_id = {}
for r in mapping:
    for i in r['ids']: by_id.setdefault(i, []).append(r['fig'])     # first figure listed = the one the calculator uses

# ---------------------------------------------------------------- 3. alloying elements of each base metal
NAME = dict(aluminum='Al', copper='Cu', manganese='Mn', silicon='Si', magnesium='Mg', zinc='Zn', tin='Sn', nickel='Ni', chromium='Cr', molybdenum='Mo', vanadium='V', boron='B', cobalt='Co', iron='Fe',
            titanium='Ti', beryllium='Be', zirconium='Zr', lead='Pb', lithium='Li', columbium='Nb', tungsten='W')
def page_text(p): return re.sub(r'\s+', ' ', PAGES[p - 1]).replace('- ', '')
def els_in(s, skip=()): return [NAME[w] for w in re.findall(r'[A-Za-z]+', s.lower()) if w in NAME and NAME[w] not in skip]
QUOTES = [   # (base, PDF page, sentence as printed, what it covers)
    ('Fe', 64, 'The alloying elements used in these steels include manganese, silicon, nickel, chromium, molybdenum, vanadium, and boron.', 'low-alloy steels (section 2.3)'),
    ('Ni', 1059, 'The common alloying elements for nickel are cobalt, iron, chromium, molybdenum, titanium, and aluminum.', 'nickel-base heat-resistant alloys (section 6.3)'),
    ('Ti', 943, 'is strengthened by alpha stabilizing additions (e.g., aluminum)', 'alpha-beta titanium alloys (section 5.4)'),
    ('Ti', 943, 'beta stabilizing elements such as vanadium, molybdenum, iron, or chromium', 'alpha-beta titanium alloys (section 5.4)'),
    ('Cu', 1189, 'These alloys contain zinc as the principal alloying element with smaller amounts of iron, aluminum, manganese, nickel, and lead present.', 'manganese bronzes (section 7.3.1)'),
    ('Cu', 1192, 'copper-base alloys containing beryllium and cobalt or nickel which cause the alloys to be precipitation hardenable', 'copper beryllium (section 7.3.2)'),
    ('Mg', 840, 'AZ31B is a wrought magnesium-base alloy containing aluminum and zinc.', 'AZ31B (section 4.2.1)'),
    ('Mg', 853, 'ZK60A is a wrought magnesium-base alloy containing zinc and zirconium.', 'ZK60A (section 4.2.3)'),
]
alloying = {b: dict(base=b, elements={}, evidence=[]) for b in ('Fe', 'Al', 'Ti', 'Ni', 'Cu', 'Mg')}
def add(base, el, ev):
    if el == base: return
    alloying[base]['elements'].setdefault(el, []).append(ev)
for k, (base, p, q, what) in enumerate(QUOTES):
    assert q.replace('- ', '') in page_text(p), (base, p, q)
    alloying[base]['evidence'].append(dict(page=p, quote=q, covers=what))
    for el in els_in(q, skip=(base,)): add(base, el, len(alloying[base]['evidence']) - 1)
# aluminium: Table 3.1 (wrought series -> major alloying elements) and the "NNNN is an Al-X-Y alloy" sentences
t31 = PAGES[302]
assert 'Table 3.1. Basic Designation for Wrought and Cast Aluminum Alloys' in t31
series = {}
for ln in t31.split('\n'):
    m = re.match(r'\s*([2-7])XXX\s+(.*?)\s{3,}', ln)
    if m and els_in(m.group(2)): series[m.group(1) + 'XXX'] = (m.group(2).strip(), els_in(m.group(2), skip=('Al',)))
assert set(series) == {'2XXX', '3XXX', '4XXX', '5XXX', '6XXX', '7XXX'}, series
for s, (txt, els) in sorted(series.items()):
    alloying['Al']['evidence'].append(dict(page=303, quote=f'{s} {txt}', covers='Table 3.1, wrought alloy groups: major alloying elements'))
    for el in els: add('Al', el, len(alloying['Al']['evidence']) - 1)
alloying['Al']['series'] = {s: els for s, (txt, els) in series.items()}
for pi in range(303, 840):
    for m in re.finditer(r'(\d{4}) is an? ((?:[A-Z][a-z]?-)+[A-Z][a-z]?) alloy', page_text(pi)):
        alloying['Al']['evidence'].append(dict(page=pi, quote=m.group(0), covers=f'alloy {m.group(1)}'))
        for el in m.group(2).split('-'): add('Al', el, len(alloying['Al']['evidence']) - 1)
# titanium: count the compositions already in engmat.json (Zenodo literature set, CC BY 4.0; handbook names with nominal wt.%)
ti = {}
for m in eng['materials']:
    if m['family'] != 'ti' or not m.get('comp'): continue
    for el, w in m['comp'].items():
        if el == 'Ti' or w <= 0: continue
        d = ti.setdefault(el, dict(n_lit=0, n_mil=0, w_lo=1.0, w_hi=0.0))
        d['n_lit' if m.get('kind') == 'literature' else 'n_mil'] += 1
        d['w_lo'] = min(d['w_lo'], round(w * 100, 2)); d['w_hi'] = max(d['w_hi'], round(w * 100, 2))
alloying['Ti']['comp'] = dict(sorted(ti.items(), key=lambda kv: -(kv[1]['n_lit'] + kv[1]['n_mil'])))
alloying['Ti']['comp_source'] = 'compositions in engmat.json: Salvador et al., Zenodo doi:10.5281/zenodo.5727737 (CC BY 4.0), at.% formula converted to wt.%; MIL-HDBK-5J alloy names with nominal wt.%'
for el in ti: add('Ti', el, 'comp')

meta = dict(
    built='2026-12-28',
    note='Best-fit (mean) S/N equations of axial tests on small specimens. They are not design allowables. Each holds only for the stress ratios and lives that were tested; the handbook prints that caution with every figure.',
    form='Log Nf = A1 - A2 log10(Seq - A4); walker: Seq = Smax (1 - R)^A3; sa_sm: Seq = Sa + c Sm - off; stress in ksi',
    source=dict(cite='MIL-HDBK-5J, Metallic Materials and Elements for Aerospace Vehicle Structures (U.S. Department of Defense, 31 January 2003)', licence='Distribution Statement A: approved for public release; distribution is unlimited',
                url=URL, file='raw/design/milhdbk5j/MIL_HDBK_5J.pdf', sha256=SHA),
    engmat_sha256=hashlib.sha256(ENG.read_bytes()).hexdigest(),
    tools=dict(pdftotext=subprocess.run(['pdftotext', '-v'], capture_output=True).stderr.decode().split('\n')[0]),
    n_figures=len(curves), n_with_equation=n_eq, n_usable=sum(1 for c in curves if any(e['usable'] for e in c['eqs'])),
    n_unnotched_rt_usable=sum(1 for c in curves if c['kt'] == 1.0 and c['temp'] == 'RT' and any(e['usable'] for e in c['eqs'])),
    n_mapped_curves=len(mapping), n_mapped_records=len(by_id), ksi_to_MPa=KSI,
    steel_rule=dict(text="polished-specimen fatigue limit about 0.5 x tensile strength up to 1400 MPa, about 700 MPa above; one-cycle strength about tensile strength + 345 MPa",
                    cite='S. H. Loewenthal, Design of Power-Transmitting Shafts, NASA RP-1123 (1984), eqs. (20), (27)', ratio=0.5, cap_MPa=700, su_cap_MPa=1400, sf1_add_MPa=345))
json.dump(dict(meta=meta, curves=curves, map=mapping, by_id=by_id, alloying=alloying), open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'{OUT.name}: {len(curves)} figures, {n_eq} with an equation, {meta["n_usable"]} evaluable from the text, {meta["n_unnotched_rt_usable"]} of those unnotched at room temperature;'
      f' {len(mapping)} curves mapped to {len(by_id)} records; {OUT.stat().st_size/1024:.0f} kB')
for b, a in alloying.items(): print(f'  {b}: {", ".join(a["elements"])}')
