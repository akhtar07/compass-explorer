#!/usr/bin/env python3
"""build_engmat.py -- engineering-materials layer for the Design pages (Materials chart, Component designer).

Every value is read by this script from a raw file pinned by sha256 (raw/design/<source>/); nothing is typed in.
Each property of each material carries {v | lo,hi, basis, src, loc} and, where units were converted, the printed
value and unit (orig).  basis: minimum | typical | range | measured | estimate  (DFT is reserved; no DFT value here).

Sources (licence evidence: docs/DATA_LICENCES_design.md)
 mil    MIL-HDBK-5J (31 Jan 2003), "Distribution Statement A. Approved for public release; distribution is unlimited."
        Superseded by MMPDS.  Room-temperature "Design Mechanical and Physical Properties" tables: Ftu and Fty are
        A/B/S-basis MINIMUM design allowables (2003, superseded); E, G and density are the handbook's single values.
        One material per table; lo/hi span every column of the table (tempers/conditions, thicknesses, grain
        directions, bases).  Plane-strain fracture toughness from the three "for information only" KIc tables.
 tilit  Salvador et al., Zenodo doi:10.5281/zenodo.5727737 (CC BY 4.0): 286 Ti alloys, one published measurement each.
 wood   USDA Forest Products Laboratory, Wood Handbook FPL-GTR-282 (2021), ch. 5, Table 5-3a, 12% moisture rows.
 nuss   Nuss & Eckelman, PLoS ONE 9(7) e101298 (2014), CC BY, Table S38: cradle-to-gate GWP and CED per kg.
 elem   public/data/ashby_elements.json of this site (pymatgen compilation): density, E, G, thermal conductivity.
Derived, labelled "estimate": density of the literature Ti alloys (ideal mixing of element volumes) and CO2 / CED of
alloys (mass-weighted element values, composition from the alloy name or formula; base metal only where the
source gives no composition).  Run with python -I.  Writes public/data/engmat.json; scripts/verify_engmat.py re-reads
the raw files with separate parsers.
"""
import csv, json, re, sys, hashlib, zipfile, subprocess, datetime, collections, bisect
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'raw/design'
PIN = {   # file -> (sha256, where it came from)
    'milhdbk5j/MIL_HDBK_5J.pdf': ('a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c',
                                  'https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/download.php?spec=MIL_HDBK_5J.139.pdf'),
    'zenodo_ti/dax-ti-static.csv': ('', 'https://zenodo.org/api/records/5727737/files/dax-ti-static.csv/content'),
    'wood_handbook/chapter_05_fpl_gtr282.pdf': ('724c99666ad364c4bd13022b5b1db09bb391166eace37bd920fee1f8d2d23204',
                                                'https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_05_fpl_gtr282.pdf (fetched from web.archive.org snapshot 20240213203805)'),
    'nist_jres/jres109_497_munro_oxides.pdf': ('f58943ef8497dd04bd2d62f64213c8dadb66609dbdc6e4a1f54ab260cfe66ab7', 'https://nvlpubs.nist.gov/nistpubs/jres/109/5/j95mun.pdf'),
    'nist_jres/jres105_709_munro_tib2.pdf': ('ad7f2932b71c70a5eecd298bca192bde8678d4c2dfaedbadfdf83259608b62c1', 'https://nvlpubs.nist.gov/nistpubs/jres/105/5/j55mun.pdf'),
    'pmc_polymers/PMC11085349.xml': ('dffd19d2015c9fd82d055ef4ff80840dee921b429b4f9f978cdc0f477f6766dd', 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=11085349&retmode=xml'),
    'pmc_polymers/PMC8912691.xml': ('b97840a72ea3caf8f412a4761e90ae6ec4bb979f2e504cb9fc2df54aa2b9fe2e', 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=8912691&retmode=xml'),
    'pmc_polymers/PMC13861945.xml': ('6fa1989d237a257f3d0e0f7583222030840a9fe2806443dbd3bcc09a28b384d5', 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=13861945&retmode=xml'),
    'nist_rm8456/RM8456_report_of_investigation.pdf': ('edbc80ec03b7f0371971920e033c4e00ffbd3b514c3b06ee21ae612aa2334b44', 'https://tsapps.nist.gov/srmext/certificates/archives/8456.pdf'),
    'arl_tr_8187/ARL-TR-8187.pdf': ('6bf51c4163f02fa36e9805e5885c24b5a6aece36f618f8767729822e56622f9e', 'https://apps.dtic.mil/sti/tr/pdf/AD1041517.pdf (fetched from web.archive.org snapshot 20250202095349)'),
    'nuss_eckelman/pone.0101298.s001': ('0aca52620929bf0d71f888fc7ab21d63d6a8a6604ed1050dd193dced4a11cec4',
                                        'https://journals.plos.org/plosone/article/file?type=supplementary&id=10.1371/journal.pone.0101298.s001'),
}
PIN['zenodo_ti/dax-ti-static.csv'] = ('a8d0c541349444a78fdacb5c3abf616383905281bbd7f166777a03dea3cc7110', PIN['zenodo_ti/dax-ti-static.csv'][1])
INCLUDE_WOOD = True; INCLUDE_CERAMICS = True; INCLUDE_POLYMERS = True          # one switch per gated family, so a licence decision can drop a family without other edits
KSI, LBIN3, KSIIN = 6.894757, 27.679905, 1.0988435   # ksi->MPa (10^3 ksi->GPa), lb/in^3->g/cm^3, ksi*in^0.5->MPa*m^0.5

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
for f, (h, _) in PIN.items():
    assert sha(RAW / f) == h, f'sha256 mismatch: {f}'
def r4(x): return float(f'{x:.4g}')
def pdftext(f):
    return subprocess.run(['pdftotext', '-layout', str(RAW / f), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
def P(lo, hi, basis, src, loc, k=1.0, unit=None, **kw):
    """one property; lo == hi collapses to v"""
    f = r4 if k != 1.0 else (lambda x: x)                 # converted values to 4 significant figures; SI values stay as printed
    d = {'v': f(lo * k)} if lo == hi else {'lo': f(lo * k), 'hi': f(hi * k)}
    d.update(basis=basis, src=src, loc=loc)
    if unit: d['orig'] = ({'v': lo} if lo == hi else {'lo': lo, 'hi': hi}) | {'unit': unit}
    d.update({a: b for a, b in kw.items() if b is not None})
    return d

# ------------------------------------------------------------------ elements of this site + atomic masses
from pymatgen.core import Element
AE_FILE = ROOT / 'public/data/ashby_elements.json'
AE = json.load(open(AE_FILE))['el']
MASS = lambda e: float(Element(e).atomic_mass)

# ------------------------------------------------------------------ Nuss & Eckelman Table S38
def _t(s): return ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', s))
_x = zipfile.ZipFile(RAW / 'nuss_eckelman/pone.0101298.s001').read('word/document.xml').decode('utf8')
_tb = [t for t in re.findall(r'<w:tbl>.*?</w:tbl>', _x, flags=re.S) if 'CED - 2.5%' in _t(t)]
assert len(_tb) == 1
S38 = [[_t(c).strip() for c in re.findall(r'<w:tc>.*?</w:tc>', r, flags=re.S)] for r in re.findall(r'<w:tr[ >].*?</w:tr>', _tb[0], flags=re.S)]
assert S38[0][12] == 'CED [MJ/kg]' and S38[0][16].startswith('GWP 100a') and S38[0][17].startswith('GWP - 2.5%')
def _f(s):
    try: return float(s.replace(',', ''))
    except ValueError: return None
NUSS = {}    # element -> {form: 'metal' | 'total', row, gwp:(v,lo,hi), ced:(v,lo,hi)}
for i, r in enumerate(S38[1:], start=1):
    lab = r[1]
    g, c = [_f(r[k]) for k in (16, 17, 18)], [_f(r[k]) for k in (12, 13, 14)]
    if None in g or None in c: continue
    if lab.endswith(' TOTAL'): el, form = lab[:-6], 'total'
    elif re.fullmatch(r'[A-Z][a-z]?', lab): el, form = lab, 'metal'
    else: continue
    # primary-metal row (label is exactly the element symbol) wins; otherwise the supply-weighted TOTAL row
    if el not in NUSS or (form == 'metal' and NUSS[el]['form'] == 'total'):
        NUSS[el] = dict(form=form, row=i, label=lab, process=r[7], gwp=g, ced=c)
# which rows an element has: 'metal' (bare-symbol primary row), 'routes_primary' (split by route or dataset, all primary: the
# TOTAL row combines primary routes only), 'routes_mixed' (routes include secondary/scrap: TOTAL is a supply mix), 'total_only'
for el, n in NUSS.items():
    if n['form'] == 'metal': n['kind'] = 'metal'; continue
    rr = [r for r in S38[1:] if r[1].startswith(el + ' (') or r[1].startswith(el + '  (')]
    n['routes'] = [r[1] for r in rr]
    n['kind'] = 'total_only' if not rr else 'routes_mixed' if any(re.search('secondary|scrap', r[1] + ' ' + r[7], re.I) for r in rr) else 'routes_primary'
NUSS_NOTE = dict(metal='', routes_primary='; the source splits primary production by route or dataset and its TOTAL row combines those primary routes only, so it is a primary-production value',
                 routes_mixed='; the source splits production by route, including secondary (recycled) routes; its supply-weighted TOTAL row is used, so this is a supply-mix value',
                 total_only='; no primary-production row in the source; its supply-weighted TOTAL row is used, so this is a supply-mix value')
def lca_tag(comp_w):
    """which kind of Table S38 row a CO2 / CED value rests on: 'primary' (every element from its primary-production row) or
    'supply_mix' (at least one element has no such row and its supply-weighted TOTAL row is used); mix_w = mass fraction from TOTAL rows"""
    mix = sorted(e for e in comp_w if NUSS[e]['kind'] in ('routes_mixed', 'total_only'))
    if not mix: return {'lca': 'primary'}
    return {'lca': 'supply_mix', 'mix_w': round(sum(comp_w[e] for e in mix), 6), 'mix_els': mix}
def lca(comp_w, how):
    """mass-weighted GWP and CED of a composition {el: mass fraction}; None if any element is missing"""
    if any(e not in NUSS for e in comp_w): return None
    out = {}
    for k, key in (('co2', 'gwp'), ('ced', 'ced')):
        v, lo, hi = (sum(w * NUSS[e][key][j] for e, w in comp_w.items()) for j in range(3))
        rows = ', '.join(f"{e}: row {NUSS[e]['row']} '{NUSS[e]['label']}'" for e in comp_w)
        d = {'v': r4(v), 'lo': r4(lo), 'hi': r4(hi), 'basis': 'estimate', 'src': 'nuss', 'loc': f'Table S38, {rows}', 'how': how}
        d.update(lca_tag(comp_w))
        out[k] = d
    return out

mats = []
dropped = collections.defaultdict(list)

# ------------------------------------------------------------------ MIL-HDBK-5J
MILTXT = pdftext('milhdbk5j/MIL_HDBK_5J.pdf')
LINES = [(pi + 1, l) for pi, pg in enumerate(MILTXT.split('\f')) for l in pg.split('\n')]
TIT = re.compile(r'^\s*Table\s+(\d+\.\d+\.\d+\.\d+)\s*\(([a-z]\d*)\)\.?\s+(.*)$')
ANYT = re.compile(r'^\s*Table\s+\d+\.\d+(\.\d+)*')
NUM = re.compile(r'^(\d+(?:\.\d+)?)(?:[a-z](?:,[a-z])*)?$')      # 130b, 22a,b: value with footnote marks
DOTS = re.compile(r'(\.\s?){3,}')
ORROW = r'^(L & LT|LT & ST|L-T|S-T|LT|ST|L|T)[a-h]?(?=[\s.])'
def nums(s): return [float(m.group(1)) for m in map(NUM.match, s.split()) if m]
def joinl(parts):
    s = ''
    for p in parts: s = (s[:-1] + p) if s.endswith('-') and p[:1].islower() else (s + ('' if s.endswith('-') or not s else ' ') + p)
    return re.sub(r'\s+', ' ', s).strip()
WORDS = ('annealed', 'tempered', 'aged', 'treated', 'normalized', 'relieved')
def clean_temper(t):
    t = t.strip(' .,')
    t = re.sub(r'(\d)[a-c](?:,[a-c])?(?=$|[\s,])', r'\1', t)       # T42a -> T42, "T6a and T652" -> "T6 and T652" (footnote marks)
    for w in WORDS:
        if re.search(w + r'[a-z]$', t): t = t[:-1]                 # "tempereda" -> "tempered"
    return t
FAM = [('2.', 'steel'), ('3.', 'al'), ('4.', 'mg'), ('5.', 'ti'), ('6.', 'ni'), ('7.2', 'be'), ('7.3', 'cu'), ('7.4', 'ni')]   # 7.2 beryllium, 7.3 copper alloys, 7.4 Co-base (MP35N, MP159)
BASE = {'al': 'Al', 'mg': 'Mg', 'ti': 'Ti', 'be': 'Be'}
starts = [i for i, (_, l) in enumerate(LINES) if TIT.match(l) and 'Design Mechanical and Physical Properties' in l]
allt = [i for i, (_, l) in enumerate(LINES) if ANYT.match(l)]
blocks = collections.OrderedDict()
for s in starts:
    m = TIT.match(LINES[s][1]); j = bisect.bisect_right(allt, s)
    blocks.setdefault(f'{m.group(1)}({m.group(2)})', []).append((s, min(allt[j] if j < len(allt) else len(LINES), s + 140)))

def parse_table(key, segs):
    L = [x for s, e in segs for x in LINES[s:e]]
    title = [TIT.match(L[0][1]).group(3).strip()]
    for _, l in L[1:6]:
        if re.match(r'^\s*Specification', l): break
        if l.strip(): title.append(l.strip())
    d = dict(key=key, title=joinl(title), pages=sorted({L[0][0]} | {LINES[s][0] for s, _ in segs}), Ftu=[], Fty=[], E=[], G=[], rho=[], temper=[], basis=set())
    mode = None
    for _, l in L:
        s = l.strip(); body = DOTS.sub(' ', s)
        if re.match(r'^(Temper|Condition)\b', s):
            d['temper'] += [clean_temper(t).replace('(F', ' °F') for t in re.split(r'\s{2,}', DOTS.sub('  ', re.sub(r'^(Temper|Condition)', '', s))) if t.strip(' .') and (len(t.strip(' .')) > 1 or t.strip(' .') in 'OF')]; mode = None
        elif re.match(r'^Basis\b', s): d['basis'] |= set(re.findall(r'\b[ABS]\b', s[5:])); mode = None
        elif re.match(r'^Ftu[a-h]?, ksi', s): mode = 'Ftu'; d['Ftu'] += nums(body.split('ksi', 1)[1].lstrip(':'))
        elif re.match(r'^Fty[a-h]?, ksi', s): mode = 'Fty'; d['Fty'] += nums(body.split('ksi', 1)[1].lstrip(':'))
        elif re.match(r'^(Fcy|Fsu|Fbru|Fbry|e, percent|Ec,|Physical Properties)', s) or s.startswith('µ'): mode = None
        elif re.match(r'^E,\s*10\s*3?\s*ksi', s): mode = 'E'; d['E'] += nums(body.split('ksi', 1)[1].lstrip(':'))
        elif re.match(r'^G,\s*10\s*3?\s*ksi', s): mode = 'G'; d['G'] += nums(body.split('ksi', 1)[1].lstrip(':'))
        elif 'lb/in' in s and not d['rho']: d['rho'] += nums(DOTS.sub(' ', s.split('lb/in', 1)[1]).lstrip('.3 ')); mode = None
        elif mode in ('Ftu', 'Fty') and re.match(ORROW, s): d[mode] += nums(re.sub(ORROW, ' ', body, count=1))      # "LTc" = LT with footnote mark c
        elif mode in ('E', 'G') and re.match(r'^(LT|ST|L)[a-h]?[\s.]', s): d[mode] += nums(re.sub(r'^(LT|ST|L)[a-h]?', '', body))
    return d

def name_comp(title):
    """mass fractions from a titanium alloy name such as Ti-6Al-4V (numbers are nominal wt.%, Ti balance)"""
    m = re.search(r'\bTi((?:-\d+(?:\.\d+)?[A-Z][a-z]?)+)', title)
    if not m: return None
    c = {}
    for x, e in re.findall(r'-(\d+(?:\.\d+)?)([A-Z][a-z]?)', m.group(1)): c[e] = c.get(e, 0) + float(x) / 100
    c['Ti'] = 1 - sum(c.values())
    return {e: round(w, 6) for e, w in c.items()}

MILT = {}
for key, segs in blocks.items():
    if key.startswith('7.5'): dropped['mil_not_a_metal'].append(key); continue      # aramid-fibre / aluminium laminates
    d = parse_table(key, segs)
    miss = [k for k in ('Ftu', 'Fty', 'E', 'rho') if not d[k]]
    ok = not miss and all(5 <= x <= 400 for x in d['Ftu'] + d['Fty']) and all(3 <= x <= 80 for x in d['E']) and all(0.03 <= x <= 0.4 for x in d['rho']) \
        and min(d['Fty']) <= min(d['Ftu']) and max(d['Fty']) <= max(d['Ftu']) and all(1 <= x <= 30 for x in d['G'])
    if not ok: dropped['mil_table_not_parsed'].append(key + (' (missing ' + ','.join(miss) + ')' if miss else ' (range check)')); continue
    fam = next(f for p, f in FAM if key.startswith(p))
    name = re.sub(r'^Design Mechanical and Physical Properties of\s*', '', d['title'])
    # the specification row under the title is sometimes extracted on the title lines: cut the name at the first specification or dot leader
    name = re.split(r'\s+(?=(?:AMS\b|AMS-|ASTM\b|MIL-|QQ-|WW-|Alloy \. \.|See steels listed))', name)[0].strip(' ,;&')
    name = re.sub(r'\s*[—-]+\s*(Continued|Concluded)$', '', name)
    loc = f"Table {key}, PDF p. {'/'.join(map(str, d['pages']))}"
    cond = list(dict.fromkeys(d['temper']))
    bl = '/'.join(sorted(d['basis'])) or None
    props = dict(
        rho=P(min(d['rho']), max(d['rho']), 'typical', 'mil', loc, LBIN3, 'lb/in^3'),
        E=P(min(d['E']), max(d['E']), 'typical', 'mil', loc, KSI, '10^3 ksi'),
        sy=P(min(d['Fty']), max(d['Fty']), 'minimum', 'mil', loc, KSI, 'ksi', n=len(d['Fty']), stat=bl),
        uts=P(min(d['Ftu']), max(d['Ftu']), 'minimum', 'mil', loc, KSI, 'ksi', n=len(d['Ftu']), stat=bl))
    if d['G']: props['G'] = P(min(d['G']), max(d['G']), 'typical', 'mil', loc, KSI, '10^3 ksi')
    m = dict(id='mil:' + key, name=name, family=fam, src='mil', cond=cond, props=props)
    comp = name_comp(name) or ({'Ti': 1.0} if fam == 'ti' and 'Commercially Pure' in name else None)
    how = None
    if comp: m['comp'] = comp; how = 'nominal wt.% from the alloy name, Ti balance'
    elif fam in ('al', 'mg', 'be') or key.startswith(('2.2', '2.3')):
        b = BASE.get(fam) or 'Fe'; comp = {b: 1.0}; m['base'] = b
        how = f'base metal only ({b}); the handbook table gives no composition, alloying additions ignored'
    else:
        b = BASE.get(fam)
        if b: m['base'] = b
    if comp:
        e = lca(comp, how)
        if e: props.update(e)
    MILT[key] = (m, d)
    mats.append(m)

# ---- plane-strain fracture toughness tables ("These values are for information only")
def kic_tail(toks):
    """... max avg min CoV [spec]  ->  (max, avg, min), index of max"""
    for j in range(len(toks) - 1, 2, -1):
        if re.fullmatch(r'\d+\.\d', toks[j]) and all(re.fullmatch(r'\d+', t) for t in toks[j - 3:j]):
            return tuple(float(t) for t in toks[j - 3:j]), j - 3
    return None, None
def table_span(prefix):
    idx = [i for i, (_, l) in enumerate(LINES) if re.match(r'^\s*Table\s+' + re.escape(prefix) + r'\.', l)]
    assert idx, prefix
    j = bisect.bisect_right(allt, idx[-1]); end = allt[j] if j < len(allt) else len(LINES)
    return idx[0], min(end, idx[-1] + 120)
KREC = []     # dict(alloy, cond, form, ori, ys=(lo,hi)|None, k=(max,avg,min), page, table)
ORI = r'[LTSCR]-[LTSCR]'
a, b = table_span('3.1.2.1.6')
for pg, l in LINES[a:b]:
    m = re.match(r'^\s*(\d{4})-(T\w+)\s+(Hand Forging|Die Forging|Forged Bar|Forging|Plate|Extrusion|Bar|Sheet)\s+(' + ORI + r')\s+(.*)$', l)
    if not m: continue
    k, _ = kic_tail(m.group(5).split())
    if k: KREC.append(dict(alloy=m.group(1), cond=m.group(2), form=m.group(3), ori=m.group(4), ys=None, k=k, page=pg, table='3.1.2.1.6'))
a, b = table_span('2.1.2.1.3')
for pg, l in LINES[a:b]:
    m = re.match(r'^\s*(\S.*?)\s{2,}(\S.*?)\s{2,}(\S.*?)\s{2,}(' + ORI + r')c?\s+(\d+)(?:-(\d+))?\s+(.*)$', l)
    if not m: continue
    k, _ = kic_tail(m.group(7).split())
    if not k: continue
    form = m.group(3) + (' Forging' if m.group(3) == 'Hand' else '')          # "Hand / Forging" is printed on two lines
    cond = m.group(2).replace('(F', ' °F')                                    # the degree sign is lost by the text extraction
    KREC.append(dict(alloy=m.group(1), cond=cond, form=form, ori=m.group(4), ys=(float(m.group(5)), float(m.group(6) or m.group(5))), k=k, page=pg, table='2.1.2.1.3'))
a, b = table_span('5.1.2.1.1')
seg = [(pg, l) for pg, l in LINES[a:b] if l.strip()]
for i, (pg, l) in enumerate(seg):
    m = re.match(r'^\s*(' + ORI + r')\s+(\d+)-(\d+)\s+(.*)$', l)
    if not m: continue
    k, _ = kic_tail(m.group(4).split())
    prev = next(s[1].split() for s in seg[i - 1::-1] if re.match(r'^\s*Ti-', s[1]))
    nxt = next(s[1].split() for s in seg[i + 1:] if re.match(r'^\s*Annealed', s[1]))
    if k: KREC.append(dict(alloy=prev[0], cond=f'{prev[1]} {nxt[0]}', form=f'{prev[2]} {nxt[1]}', ori=m.group(1), ys=(float(m.group(2)), float(m.group(3))), k=k, page=pg, table='5.1.2.1.1'))
assert len(KREC) > 60, len(KREC)
def kprop(recs):
    loc = f"Table {recs[0]['table']} (for information only), PDF p. {'/'.join(map(str, sorted({r['page'] for r in recs})))}: " + \
          '; '.join(f"{r['alloy']}{'-' if r['ys'] is None else ' '}{r['cond']} {r['form']} {r['ori']}" for r in recs)
    lo, hi = min(r['k'][2] for r in recs), max(r['k'][0] for r in recs)
    avg = sorted({r['k'][1] for r in recs})
    return P(lo, hi, 'range', 'mil', loc, KSIIN, 'ksi*in^0.5', avg=[r4(a * KSIIN) for a in (avg[0], avg[-1])], n=len(recs))
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower().replace('-.', '-0.'))
# aluminium: attach to the design table of the same alloy and product form whose only temper is the tested temper
g = collections.defaultdict(list)
for r in KREC:
    if r['table'] == '3.1.2.1.6': g[(r['alloy'], r['cond'], r['form'])].append(r)
n_al = 0
for (alloy, temper, form), recs in g.items():
    for key, (m, d) in MILT.items():
        nm = m['name']
        if m['family'] != 'al' or not re.match(alloy + r'\b', nm) or set(m['cond']) != {temper}: continue
        fw = form.split()[-1]
        if fw not in nm or (('Hand' in form) != ('Hand' in nm)): continue
        m['props']['kic'] = kprop(recs); n_al += 1
# steels and titanium: the KIc tables carry the yield-strength range of the tested lots, so each alloy / condition / form is a
# record of its own; density and modulus come from that alloy's design tables when they exist
g = collections.defaultdict(list)
for r in KREC:
    if r['ys']: g[(r['alloy'], r['cond'], r['form'], r['table'])].append(r)
for (alloy, cond, form, tab), recs in g.items():
    fam = 'steel' if tab.startswith('2') else 'ti'
    loc = f"Table {tab} (for information only), PDF p. {'/'.join(map(str, sorted({r['page'] for r in recs})))}"
    props = dict(sy=P(min(r['ys'][0] for r in recs), max(r['ys'][1] for r in recs), 'range', 'mil', loc + ', yield strength range of the tested lots', KSI, 'ksi'),
                 kic=kprop(recs))
    same = [(m, d) for m, d in MILT.values() if norm(m['name']).startswith(norm(alloy)) and m['family'] == fam]
    if same:
        for k in ('rho', 'E', 'G'):
            v = [x for m, d in same for x in d[k]]
            if v: props[k] = P(min(v), max(v), 'typical', 'mil', 'design tables of the same alloy: ' + ', '.join('Table ' + d['key'] for m, d in same), KSI if k != 'rho' else LBIN3, 'lb/in^3' if k == 'rho' else '10^3 ksi')
    m = dict(id=f"milk:{norm(alloy)}-{norm(cond)[:16]}-{norm(form)}", name=f'{alloy} {form}'.replace('  ', ' '), family=fam, src='mil', cond=[cond], props=props, kind='fracture record')
    comp = name_comp(alloy)
    if comp:
        m['comp'] = comp; e = lca(comp, 'nominal wt.% from the alloy name, Ti balance')
        if e: props.update(e)
    mats.append(m)
assert len({m['id'] for m in mats}) == len(mats)

# ------------------------------------------------------------------ literature Ti alloys (Zenodo 5727737)
TOK = re.compile(r'([A-Z][a-z]?)([0-9]*\.?[0-9]+)')
with open(RAW / 'zenodo_ti/dax-ti-static.csv', newline='', encoding='utf8') as fh: TI = list(csv.DictReader(fh))
assert len(TI) == 286
for r in TI:
    fl = lambda k: float(r[k]) if r[k] not in ('', None) else None
    toks = TOK.findall(r['formula']); assert ''.join(a + b for a, b in toks) == r['formula'], r['formula']
    at = {}
    for e, x in toks: at[e] = at.get(e, 0) + float(x)
    tot = sum(at.values()); assert abs(tot - 1) < 0.02 or abs(tot - 100) < 2, (r['formula'], tot)
    at = {e: x / tot for e, x in at.items()}          # formulas are written as fractions or as percent
    mw = {e: x * MASS(e) for e, x in at.items()}; W = sum(mw.values())
    comp = {e: round(v / W, 6) for e, v in mw.items()}
    loc = f"dax-ti-static.csv id {r['id']} (doi:{r['R2']})"
    comp_test = fl('DAR') is not None and fl('DAR') < 0
    props = {}
    for key, col in (('E', 'YM'), ('sy', 'YS'), ('uts', 'UTS')):
        v = fl(col)
        if v is None or v <= 0: continue
        if key == 'uts' and comp_test: continue          # the UTS column holds a maximum compressive stress in compression tests
        p = P(v, v, 'measured', 'tilit', loc); e = fl(col + '_err')
        if e: p['err'] = e
        if key == 'sy' and comp_test: p['note'] = 'compression test'
        props[key] = p
    if not props: dropped['tilit_no_E_or_strength'].append(r['id']); continue
    if all(e in AE and AE[e].get('rho') for e in at):
        vol = sum(mw[e] / AE[e]['rho'] for e in at)
        props['rho'] = dict(v=r4(W / vol), basis='estimate', src='elem', loc='ideal mixing of element volumes: sum(x_i M_i) / sum(x_i M_i / rho_i), at.% from ' + loc,
                            how='not measured in the source; element densities from ashby_elements.json, atomic masses from pymatgen')
    e = lca(comp, 'at.% formula of the source converted to mass fractions')
    if e: props.update(e)
    mats.append(dict(id=f"tilit:{r['id']}", name=r['eid'], family='ti', src='tilit', cond=[r['condition'].strip()] if r['condition'].strip() else [],
                     props=props, comp=comp, phases=[r[k] for k in ('ph1', 'ph2', 'ph3') if r[k]], doi=r['R2'], kind='literature'))

# ------------------------------------------------------------------ woods (Wood Handbook Table 5-3a, 12% moisture content)
n_wood = 0
# footnote marks d and e are glued to two names by the text extraction (the PDF prints them as superscripts)
WOOD_MARKS = {'Hickory, trued': 'Hickory, true', 'Douglas-fire': 'Douglas-fir'}
if INCLUDE_WOOD:
    WT = pdftext('wood_handbook/chapter_05_fpl_gtr282.pdf')
    group = sect = None; pend = None
    for pi, pg in enumerate(WT.split('\f')):
        if 'Table 5–3a.' not in pg: continue
        on = False
        for l in pg.split('\n'):
            if l.startswith('Table 5–3a.'): on = True; continue
            if not on: continue
            if re.match(r'^(a|b|c|d|e)$', l.strip()) or l.startswith('Table 5–3b'): on = False; continue
            s = l.strip()
            if s in ('Hardwoods', 'Softwoods'): sect = s[:-1].lower(); group = None; continue
            m = re.match(r'^(\s*)(.*?)\s*(Green|12%)\s+(\d\.\d\d\s.*)$', l)
            if not m:
                if s and not re.search(r'\d', s) and len(s) < 30 and not l.startswith('  ' * 8) and sect:    # genus header such as "Ash"
                    group = WOOD_MARKS.get(s.replace('—con.', ''), s.replace('—con.', ''))
                continue
            ind, nm, mc, rest = m.groups(); t = rest.split()
            if len(t) != 10: continue
            if mc == 'Green':
                pend = (f'{group}, {nm}' if ind and group else nm) if nm else None
                if nm and not ind: group = None
                continue
            if not pend: continue
            num = lambda x: None if x == '—' else float(x.replace(',', ''))
            sg, mor, moe, cpar = num(t[0]), num(t[1]), num(t[2]), num(t[5])
            if None in (sg, mor, moe, cpar): dropped['wood_row_incomplete'].append(pend); pend = None; continue
            loc = f'Table 5-3a (metric), chapter PDF p. {pi + 1}, row "{pend}", 12% moisture content'
            props = dict(
                rho=dict(v=r4(sg * 1.12), basis='typical', src='wood', loc=loc, orig={'v': sg, 'unit': 'specific gravity (oven-dry mass, volume at 12% MC)'},
                         how='density at 12% moisture content = specific gravity x (1 + 0.12) x 1.000 g/cm^3'),
                E=P(moe, moe, 'typical', 'wood', loc, 1e-3, 'MPa', note='static bending, along the grain; species average of clear straight-grained specimens'),
                sy=P(cpar, cpar, 'typical', 'wood', loc, 1e-3, 'kPa', note='compression parallel to grain (maximum crushing strength); wood has no yield point'),
                mor=P(mor, mor, 'typical', 'wood', loc, 1e-3, 'kPa', note='modulus of rupture in static bending'))
            mats.append(dict(id='wood:' + norm(pend), name=pend, family='wood', src='wood', cond=['12% moisture, along the grain', sect], props=props)); n_wood += 1; pend = None
    assert n_wood > 50, n_wood
assert len({m['id'] for m in mats}) == len(mats), [k for k, v in collections.Counter(m['id'] for m in mats).items() if v > 1]
assert all(('Beryllium' in m['name'] and 'Copper' not in m['name']) == (m['family'] == 'be') for m in mats if m['src'] == 'mil'), 'beryllium family'

# ------------------------------------------------------------------ technical ceramics: two NIST evaluations (J. Res. NIST, public domain)
# Brittle materials get NO yield strength (sy): flexural strength goes to `mor`, compressive strength to `sc`, so that no index
# built on sy silently compares a modulus of rupture with a metal yield strength.
n_cer = 0
if INCLUDE_CERAMICS:
    # (1) Munro 2004, Table 1: zero-porosity fit parameters of E(T, phi) = E0 (1 - aT)(1 - phi)^n and B(T, phi) = B0 (1 - bT)(1 - phi)^m
    OXF = 'nist_jres/jres109_497_munro_oxides.pdf'
    for pi, pg in enumerate(pdftext(OXF).split('\f')):
        if 'Table 1. Parameter values' not in pg: continue
        on = False
        for l in pg.split('\n'):
            if l.startswith('Material '): on = True; continue
            t = l.split()
            if not on or len(t) < 15 or not re.fullmatch(r'[A-Z][A-Za-z0-9.(),]*', t[0]) or t[-11] != 'to' or t[-8] != 'to': continue
            formula = re.sub(r'(?<=\d)[a-o](?:,[a-o])*$', '', t[0])           # footnote marks glued to the formula: Al6Si2O13a, TiO2c
            rho, E0, a, n, B0 = t[2], t[-6], t[-5], t[-4], t[-3]
            if not re.fullmatch(r'\d+(\.\d+)?', rho): dropped['oxide_no_density'].append(formula); continue            # doped HfO2 / ZrO2: "n/a"
            if '{' in E0: dropped['oxide_E0_approximate'].append(formula); continue                                     # braces = additional approximations
            loc = f'Table 1, PDF p. {pi + 1} (printed p. {497 + pi}), row {formula}'
            Tr = f'{t[-12]} to {t[-10]} °C'.replace('–', '-')
            props = dict(
                rho=P(float(rho), float(rho), 'evaluated', 'nistox', loc, note='theoretical density of the unstressed single crystal at room temperature: a fully dense body; sintered parts are less dense'),
                E=P(float(E0), float(E0), 'evaluated', 'nistox', loc, fit_a=float(a), fit_n=float(n),
                    note=f'fit parameter E0 of E(T, φ) = E0 (1 − aT)(1 − φ)^n: polycrystalline, zero porosity φ, T = 0 °C; a = {a} × 10⁻⁴ /°C, n = {n}; fitted over {Tr} and porosity {t[-9]} to {t[-7]}; '
                         'the source estimates a relative expanded uncertainty of 5 % for the computed modulus'))
            if '{' not in B0:
                e0, b0 = float(E0), float(B0)
                props['G'] = dict(v=r4(3 * b0 * e0 / (9 * b0 - e0)), basis='estimate', src='nistox', loc=loc,
                                  how=f'G = 3 B E / (9 B − E) (Eq. 8 of the source, isotropic polycrystal) with the fit parameters E0 = {E0} GPa and B0 = {B0} GPa (zero porosity, 0 °C)')
            mats.append(dict(id='ox:' + formula, name=formula, family='ceramic', src='nistox', cond=['polycrystalline, fully dense (zero-porosity fit)', '0 °C'], props=props, kind='evaluation')); n_cer += 1
    assert n_cer >= 15, n_cer
    # (2) Munro 2000, Table 1: trend values for polycrystalline TiB2; the 20 °C column
    TBF = 'nist_jres/jres105_709_munro_tib2.pdf'
    TB = pdftext(TBF).split('\f')
    tb_name = re.search(r'Material Properties of (Titanium Diboride)', TB[0]).group(1)
    TROW = dict(rho=('Density', 1, None), E=('Elastic modulus', 1, None), G=('Shear modulus', 1, None), mor=('Flexural strength', 1, None), sc=('Compressive strength', 1000.0, 'GPa'),
                kic=('Fracture toughness', 1, None), kappa=('Thermal conductivity', 1, None))
    TNOTE = dict(rho='footnote d of the table: single-crystal value', mor='flexural strength', sc='compressive strength')
    for pi, pg in enumerate(TB):
        if 'Table 1. Mutually consistent' not in pg: continue
        L = pg.split('\n')
        hdr = next(l for l in L if l.startswith('Property '))
        c20 = hdr.index(' 20 ') + 1
        spec = joinl([l.strip() for l in L[L.index(next(l for l in L if 'Table 1. Mutually consistent' in l)):][:2]])
        cm = re.search(r'mass fraction of TiB2 \S (\d+) %, \S+ = \((\d\.\d)\S(\d\.\d)\) g/cm3 and g = \((\d)\S(\d)\)', spec); assert cm, spec     # the caption's ≥, ± and µ are private-use glyphs in the PDF
        tb_cond = f'polycrystalline, mass fraction TiB2 ≥ {cm.group(1)} %, density ({cm.group(2)} ± {cm.group(3)}) g/cm³, mean grain size ({cm.group(4)} ± {cm.group(5)}) µm'
        props = {}
        for key, (lab, k, unit) in TROW.items():
            l = next(l for l in L if l.startswith(lab + ' ') and '(' in l)
            m = re.search(r'\S+', l[c20 - 3:]); assert m and abs(m.start() - 3) <= 3 and re.fullmatch(r'\d+(\.\d+)?', m.group(0)), (lab, l)
            ur = l.split()[-1]
            v = float(m.group(0))
            props[key] = P(v, v, 'evaluated', 'nisttib2', f'Table 1, PDF p. {pi + 1} (printed p. {709 + pi}), row "{lab}", 20 °C column', k, unit,
                           ur_pct=float(ur) if re.fullmatch(r'\d+(\.\d+)?', ur) else None, note=TNOTE.get(key))
        mats.append(dict(id='cer:TiB2', name=f'{tb_name} (TiB2)', family='ceramic', src='nisttib2', cond=[tb_cond, '20 °C'],
                         props=props, kind='evaluation')); n_cer += 1

# ------------------------------------------------------------------ polymers: three CC BY articles (JATS XML from PubMed Central) + NIST RM 8456
# One record per material and source: the specimens differ between sources (grade, moulding, plate), so values are never merged
# across sources.  Only the authors' own measured columns are read; reference / literature columns of the same tables are not.
import html as _html
def jats_tables(f):
    """{'Table 1': (rows, caption, foot)}; rows = list of cell-text lists.  Regular expressions on the raw XML (the verifier uses ElementTree)."""
    x = (RAW / f).read_text(encoding='utf8'); out = {}
    cell = lambda c: re.sub(r'\s+', ' ', _html.unescape(re.sub(r'<[^>]+>', '', c))).strip()
    for tw in re.findall(r'<table-wrap[ >].*?</table-wrap>', x, flags=re.S):
        lab = cell(re.search(r'<label>(.*?)</label>', tw, flags=re.S).group(1))
        cap = re.search(r'<caption>(.*?)</caption>', tw, flags=re.S); foot = re.search(r'<table-wrap-foot>(.*?)</table-wrap-foot>', tw, flags=re.S)
        rows = [[cell(c) for c in re.findall(r'<t[dh][ >].*?</t[dh]>|<t[dh]/>', tr, flags=re.S)] for tr in re.findall(r'<tr[ >].*?</tr>', tw, flags=re.S)]
        out[lab] = (rows, cell(cap.group(1)) if cap else '', cell(foot.group(1)) if foot else '')
    return out, x
PM = re.compile(r'(\d+(?:\.\d+)?)(?: ± (\d+(?:\.\d+)?))?')          # "3.53 ± 0.08" or "54"
def pm(sv):
    m = PM.fullmatch(sv)
    return (float(m.group(1)), float(m.group(2)) if m.group(2) else None) if m else None
def PE_(val, src, loc, k=1.0, unit=None, **kw):
    """measured value with its ± as err (same unit as the value served)"""
    d = P(val[0], val[0], 'measured', src, loc, k, unit, **kw)
    if val[1] is not None: d['err'] = r4(val[1] * k)
    return d
n_pol = 0
if INCLUDE_POLYMERS:
    # ---- (1) Gaarud et al., Polymers 16, 1287 (2024): epoxy systems, PMMA, PC; Table 1 (23 °C) and Table 2 (K_Q at RT)
    F1 = 'pmc_polymers/PMC11085349.xml'
    T, X = jats_tables(F1)
    r1, cap1, _ = T['Table 1']; r2, cap2, _ = T['Table 2']
    assert r1[0][:6] == ['Material', 'ρ (g/cm3)', 'HB (MPa)', 'E (GPa)', 'σy (MPa)', 'σM (MPa)'], r1[0]
    assert r2[0][:3] == ['Material', 'σy, σM (MPa)', 'KQ (MPa√m)'] and '23 °C' in cap1 and 'do not fulfil plane-strain conditions' in cap2
    kq = {}; blk = None
    for r in r2[1:]:
        if len([c for c in r if c]) == 1: blk = [c for c in r if c][0]; continue
        if blk == 'RT': kq[r[0].replace(' ', '')] = r
    for r in r1[2:]:
        nm = r[0]; key = nm.replace(' ', '')
        loc = f'Table 1, row "{nm}"'
        approx = [h for h, c in zip(r1[0][1:6], r[1:6]) if c.startswith('~')]
        props = {}
        for k_, col, kw in (('rho', 1, {}), ('E', 3, {}), ('sy', 4, dict(note='yield stress, ISO 527 tensile test')), ('uts', 5, dict(note='ultimate tensile stress σM, ISO 527'))):
            v = pm(r[col])
            if v: props[k_] = PE_(v, 'polcern', loc, **kw)
        flags = []
        if key in kq:
            q = kq[key]; v = pm(q[2]); valid = '#' not in q[-1]
            if v and valid: props['kic'] = PE_(v, 'polcern', f'Table 2, room-temperature block, row "{q[0]}"', note='K_Q of ISO 13586 (SENB, razor-sharpened notch); the source states that the plane-strain size criterion is fulfilled for this material, so K_Q is a valid K_Ic')
            elif v: dropped['polymer_KQ_not_plane_strain'].append(nm)
            s2 = pm(q[1]); s1 = pm(r[4])
            if s1 and s2 and s1[0] != s2[0]: flags.append(f'Yield stress: Table 1 of the source gives {r[4]} MPa (used here), its Table 2 gives {q[1]} MPa for the same material.')
        if approx: dropped['polymer_value_approximate'].append(f"{nm}: {', '.join(approx)}")
        if len(props) < 2: dropped['polymer_too_few_values'].append(nm); continue
        thermo = nm in ('PMMA', 'PC')
        m = dict(id='polcern:' + key, name=nm if thermo or nm == 'Polyurethane' else f'{nm} epoxy system', family='polymer', src='polcern', sub='extruded 4 mm plate' if thermo else 'cast 4 mm plate',
                 cond=['23 °C', '4 mm plate, ' + ('extruded' if thermo else 'vacuum-impregnated casting'), 'density ISO 1183-1, tensile ISO 527'], props=props, kind='study', doi='10.3390/polym16091287')
        if flags: m['flags'] = flags
        mats.append(m); n_pol += 1
    # the two rules typed in above, checked against the article text: which rows are thermoplastic plate, and the standards behind [35], [37]
    assert 'Poly (methyl methacrylate) (PMMA) and polycarbonate (PC) samples were cut out of the 4 mm-thick extruded plates' in re.sub(r'<[^>]+>', '', X)
    assert re.search(r'4 mm-thick plates were produced at the CERN polymer laboratory by vacuum impregnation', re.sub(r'<[^>]+>', '', X))
    # ---- (2) Germann et al., Polymers 14, 1016 (2022): injection-moulded ISO 527-2 type 1A bars; Table 1
    F2 = 'pmc_polymers/PMC8912691.xml'
    T, X = jats_tables(F2); r1, cap1, _ = T['Table 1']; XT = re.sub(r'\s+', ' ', _html.unescape(re.sub(r'<[^>]+>', '', X)))
    assert r1[0] == ['Thermoplastic', 'Young’s Modulus in MPa', 'Yield Stress in MPa'] and 'ISO 527' in cap1 and 'standard error of the mean' in cap1
    tn = re.search(r'The specific trade names are (.*?)\. The materials do not contain any additional fillers or colorants', XT).group(1)
    TRADE = {a: g.strip() for g, a in re.findall(r'([A-Z][^(),]*?) \((PE|PMMA|POM|PP)\)', tn)}
    m_ps = re.search(r'and (Styrolution® PS \S+)$', tn)
    if m_ps: TRADE['PS'] = m_ps.group(1)
    assert 'tensile test specimens of type 1A according to ISO 527-2' in XT and 'the traverse velocity is 1 mm/min for determining Young’s modulus and 50 mm/min' in XT
    SE = re.compile(r'(\d+(?:\.\d+)?) \((\d+(?:\.\d+)?)\)')
    for r in r1[1:]:
        nm = r[0]; loc = f'Table 1, row "{nm}"'; props = {}
        for k_, col, k, unit, note in (('E', 1, 1e-3, 'MPa', 'ISO 527, 1 mm/min; ± is the standard error of the mean of 5 specimens'), ('sy', 2, 1.0, None, 'yield stress, ISO 527, 50 mm/min; ± is the standard error of the mean of 5 specimens')):
            mm = SE.fullmatch(r[col])
            if mm: props[k_] = PE_((float(mm.group(1)), float(mm.group(2))), 'polscr', loc, k, unit, note=note)
        mats.append(dict(id='polscr:' + nm, name=f'{nm} ({TRADE[nm]})', family='polymer', src='polscr', sub='injection-moulded bar', cond=['(23 ± 2) °C, 50 % r.h. (ISO 291)', 'injection-moulded ISO 527-2 type 1A bar', 'no fillers or colorants'],
                         props=props, kind='study', doi='10.3390/polym14051016')); n_pol += 1
    # ---- (3) Danilov et al., Polymers 18, 2972 (2026): commercial rods; Table 3 density, Table 7 laser-flash thermal conductivity ("Experiment" columns only)
    F3 = 'pmc_polymers/PMC13861945.xml'
    T, X = jats_tables(F3); XT = re.sub(r'\s+', ' ', _html.unescape(re.sub(r'<[^>]+>', '', X)))
    t1, t3, t7 = T['Table 1'][0], T['Table 3'][0], T['Table 7'][0]
    assert t1[0] == ['Sample', 'Structure', 'Molar Mass, g/mol', 'Commercial Grade', 'Fillers', 'Producer'] and t3[0] == ['Sample', 'Ref. Density, ρ0, kg/m3', 'Density, ρ, kg/m3']
    assert t7[0][3] == 'Thermal Conductivity, λ, W/m∙K' and t7[1][6:8] == ['Experiment', 'Ref.'], (t7[0], t7[1])
    assert 'Measurements were carried out at room temperature (28–30 °C)' in XT and 'For each polymer, density was determined using a single specimen' in XT
    G = {r[0]: r for r in t1[1:]}; D = {r[0]: r for r in t3[1:]}; K = {r[0]: r for r in t7[2:] if len(r) == 10}
    for nm in D:
        g = G[nm]; props = {}; flags = []
        v = pm(D[nm][2])
        if v: props['rho'] = PE_(v, 'polth', f'Table 3, row "{nm}", measured column', 1e-3, 'kg/m^3', note='mass and displaced water volume of a single specimen at 26 °C; ± is the repeatability of three readings')
        if nm in K:
            v = pm(K[nm][7])
            if v:
                props['kappa'] = PE_(v, 'polth', f'Table 7, row "{nm}", thermal conductivity, Experiment column', note='laser flash analysis (thermal diffusivity × specific heat × density), 28–30 °C, in air')
                ref = pm(K[nm][8])
                if ref and abs(v[0] - ref[0]) / ref[0] > 0.25: flags.append(f"Thermal conductivity: the measured value differs by {round(100 * (v[0] - ref[0]) / ref[0]):+d} % from the literature value the source itself quotes beside it ({K[nm][8]} W/m·K).")
        grade = 'grade not stated by the supplier' if g[3] == 'n/s' else f'grade {g[3]}'
        fill = {'no': 'no fillers', 'n/s': 'fillers not stated'}.get(g[4], 'contains undisclosed additives')
        m = dict(id='polth:' + nm, name=nm, family='polymer', src='polth', sub='commercial rod', cond=[f'commercial semi-finished rod, {grade}, {fill}', re.sub(r',\s*', ', ', g[5]), 'density at 26 °C, thermal conductivity at 28–30 °C'], props=props, kind='study', doi='10.3390/polym18232972')
        if flags: m['flags'] = flags
        mats.append(m); n_pol += 1
    # ---- (4) NIST Reference Material 8456, UHMWPE: Table 1 reference values (the density in Table 2 is manufacturer information and is not used)
    F4 = 'nist_rm8456/RM8456_report_of_investigation.pdf'
    RT_ = pdftext(F4); props = {}
    assert 'Type IV tensile specimens' in RT_ and 'Crosshead speed set at 50 mm/min' in RT_ and 'Ultra High Molecular Weight Polyethylene' in RT_
    for pi, pg in enumerate(RT_.split('\f')):
        if 'Table 1. Reference Values and Uncertainties' not in pg: continue
        for k_, lab, k, unit in (('E', 'Young’s Modulus', 1e-3, 'MPa'), ('sy', 'Yield Strength', 1.0, None), ('uts', 'Ultimate Tensile Strength', 1.0, None)):
            mm = re.search(r'^\s*' + lab + r'\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+M[Pp]a\s*$', pg, flags=re.M)
            props[k_] = PE_((float(mm.group(1)), float(mm.group(3))), 'rm8456', f'Table 1, PDF p. {pi + 1}, row "{lab}"', k, unit,
                            note='NIST reference value (not certified): mean over 11 bars; ± is the expanded uncertainty U = 2 u_c' + ('; zero-slope yield point of the load-deflection curve' if k_ == 'sy' else ''))
    assert len(props) == 3
    mats.append(dict(id='rm8456:UHMWPE', name='UHMWPE (NIST RM 8456)', family='polymer', src='rm8456', sub='machined from extruded bar', cond=['ASTM D 638-96 Type IV specimens, 3.25 mm thick, machined from extruded bar', '50 mm/min', 'test temperature not stated in the report'],
                     props=props, kind='reference material')); n_pol += 1

# ------------------------------------------------------------------ glasses (in the ceramic family): ARL-TR-8187, three soda-lime-silicate float glasses, Table 1
n_glass = 0
GLF = 'arl_tr_8187/ARL-TR-8187.pdf'
if INCLUDE_CERAMICS:
    GT = pdftext(GLF); GFLAT = re.sub(r'\s+', ' ', GT)
    assert 'Approved for public release; distribution is unlimited.' in GT.split('\f')[0] and 'ARL-TR-8187' in GT.split('\f')[0]
    # the strength rows are headed "(GPa)" in the table; the report's own text states float-glass strengths of this size in MPa, so the heading is a misprint
    assert 'lower than the previously reported strength values of 249 ± 58 MPa for air and 143 ± 31 MPa for tin' in GFLAT
    assert 'Ring-on- ring equibiaxial flexure testing' in GFLAT and 'fracture toughness was determined in a dry nitrogen environment' in GFLAT and 'Resonant ultrasound spectroscopy' in GFLAT
    V3 = r'\s+(\d+(?:\.\d+)?) ± (\d+(?:\.\d+)?)(?: \((\d+)\))?' * 3 + r'\s*$'
    for pi, pg in enumerate(GT.split('\f')):
        if not re.search(r'^\s*Table 1\s+Properties of SLS glasses', pg, flags=re.M) or 'Density (g/cm3)' not in pg: continue      # the list of tables names it too
        L = pg.split('\n'); names = next(l for l in L if l.strip().startswith('Property')).split()[1:]; assert len(names) == 3, names
        def grow(pat, after=None):
            i0 = next(i for i, l in enumerate(L) if after in l) if after else 0
            m = next(m for m in (re.match(r'^\s*' + pat + V3, l) for l in L[i0:]) if m)
            g = m.groups(); return [(float(g[3 * j]), float(g[3 * j + 1]), int(g[3 * j + 2]) if g[3 * j + 2] else None) for j in range(3)]
        rho, G_, E_ = grow(r'Density \(g/cm3\)'), grow(r'Shear modulus \(GPa\)'), grow(r"Young's modulus \(GPa\)")
        tin, air, kic = grow('Tin', 'Equibiaxial Strength'), grow('Air', 'Equibiaxial Strength'), grow(r'SEPB KIc \(MPa√m\) b')
        for j, nm in enumerate(names):
            loc = f'Table 1, PDF p. {pi + 1}, column {nm}'
            lo, hi = sorted((tin[j][0], air[j][0]))
            props = dict(rho=PE_(rho[j][:2], 'arlglass', loc + ', row "Density"', note='mass and dimensions of at least 30 plates; ± is one standard deviation'),
                         E=PE_(E_[j][:2], 'arlglass', loc + ', row "Young\'s modulus"', note='resonant ultrasound spectroscopy, at least 30 plates'),
                         G=PE_(G_[j][:2], 'arlglass', loc + ', row "Shear modulus"', note='resonant ultrasound spectroscopy, at least 30 plates'),
                         mor=P(lo, hi, 'measured', 'arlglass', loc + ', rows "Equibiaxial Strength", Tin and Air', tin=dict(v=tin[j][0], sd=tin[j][1], n=tin[j][2]), air=dict(v=air[j][0], sd=air[j][1], n=air[j][2]),
                               note=f'equibiaxial (ring-on-ring, ASTM C1499) flexure strength of as-received plates, about 25 °C: mean of the tin side {tin[j][0]:g} ± {tin[j][1]:g} MPa (n = {tin[j][2]}) and of the air side {air[j][0]:g} ± {air[j][1]:g} MPa (n = {air[j][2]}); '
                                    'the scatter is large and depends on surface flaws. The table heads these rows "GPa"; the text of the report gives such strengths in MPa, so MPa is used'),
                         kic=PE_(kic[j][:2], 'arlglass', loc + ', row "SEPB KIc"', n=kic[j][2], note='single-edge precracked beam, ASTM C1421, in dry nitrogen'))
            mats.append(dict(id='glass:' + nm, name=f'Soda-lime-silicate float glass, {nm}', family='ceramic', src='arlglass', sub='float glass', cond=['6.5 mm low-iron float glass plate, as received', 'about 25 °C'], props=props, kind='study')); n_glass += 1
    assert n_glass == 3

# ------------------------------------------------------------------ pure elements (this site's element table) with Nuss & Eckelman
for el, a in AE.items():
    if a.get('rho') is None: continue
    props = {}
    for key, k2 in (('rho', 'rho'), ('E', 'E'), ('G', 'G'), ('kappa', 'kappa')):
        if a.get(k2) is not None: props[key] = dict(v=a[k2], basis='typical', src='elem', loc=f'ashby_elements.json el.{el}.{k2}')
    if el in NUSS:
        n = NUSS[el]
        for key, k2 in (('co2', 'gwp'), ('ced', 'ced')):
            props[key] = dict(v=n[k2][0], lo=n[k2][1], hi=n[k2][2], basis='typical', src='nuss', loc=f"Table S38, row {n['row']} '{n['label']}'" + (f" ({n['process']})" if n['process'] else ''),
                              note='2.5% to 97.5% uncertainty range of the source' + NUSS_NOTE[n['kind']],
                              **lca_tag({el: 1.0}))
    m = dict(id='el:' + el, name=el, family='element', src='elem', cond=[], props=props, comp={el: 1.0})
    fl = [f['text'] for f in a.get('flags', []) if set(f['keys']) & {'rho', 'E', 'G', 'kappa'}]
    if fl: m['flags'] = fl
    mats.append(m)

# ------------------------------------------------------------------ write
FAMILIES = [('steel', 'Steels'), ('al', 'Aluminium alloys'), ('ti', 'Titanium alloys'), ('ni', 'Ni / Co alloys'), ('mg', 'Magnesium alloys'),
            ('cu', 'Copper alloys'), ('be', 'Beryllium'), ('wood', 'Woods (along grain)'), ('element', 'Pure elements'),
            ('ceramic', 'Ceramics and glasses'), ('polymer', 'Polymers')]
AXES = dict(rho=('Density', 'g/cm³'), E=("Young's modulus", 'GPa'), G=('Shear modulus', 'GPa'), sy=('Yield strength', 'MPa'), uts=('Tensile strength', 'MPa'),
            kic=('Fracture toughness K_Ic', 'MPa·m^0.5'), kappa=('Thermal conductivity', 'W/m·K'), co2=('CO₂ footprint (primary production; supply mix marked)', 'kg CO₂e/kg'),
            ced=('Cumulative energy demand (primary production; supply mix marked)', 'MJ/kg'), mor=('Flexural strength (modulus of rupture)', 'MPa'), sc=('Compressive strength', 'MPa'))
for m in mats:
    if m.get('comp'): m['principal'] = [e for e, w in sorted(m['comp'].items(), key=lambda t: -t[1])[:4] if w >= 0.01]
cnt = collections.Counter(m['family'] for m in mats)
meta = dict(
    built=datetime.date.today().isoformat(),
    note='First-pass screening data, not design allowables. basis says what kind of number each value is; do not mix them blindly.',
    basis=dict(minimum='A-, B- or S-basis minimum design allowable (MIL-HDBK-5J, 2003, superseded by MMPDS)', typical='typical or average value as tabulated by the source',
               range='lowest to highest value reported by the source', measured='one published measurement', evaluated='evaluated trend value or fitted parameter from a critical evaluation of published data (NIST); see the note of each value', estimate='computed here from other sourced values; see "how"',
               DFT='computed by density-functional theory (none in this file)'),
    axes={k: dict(label=a, unit=u, n=sum(k in m['props'] for m in mats)) for k, (a, u) in AXES.items()},
    lca=dict(primary='primary production: every element of the composition rests on primary production in Table S38 (the row labelled with the bare element symbol, or a TOTAL row that combines primary routes only)',
             supply_mix='supply mix: for at least one element the source has no single primary-production value (no primary row, or production split by route including secondary/recycled routes), so its supply-weighted TOTAL row is used; mix_w is the mass fraction that rests on TOTAL rows, mix_els the elements. '
                        'Not directly comparable with primary-production values. An alloy estimated from a base metal or a composition inherits the rows of its elements.'),
    n_lca=dict(collections.Counter(m['props']['co2']['lca'] for m in mats if 'co2' in m['props'])),
    families=[dict(id=f, label=l, n=cnt.get(f, 0)) for f, l in FAMILIES if cnt.get(f)],
    families_absent=['carbide and nitride ceramics', 'glasses other than soda-lime-silicate float glass', 'elastomers', 'foams', 'composites'],      # no open, machine-readable source has passed the licence gate for these
    brittle=dict(families=['ceramic'], rule='Brittle families carry no yield strength (sy). Flexural strength (modulus of rupture) is the property mor, compressive strength the property sc; neither enters a performance index. '
                 'An index that contains sy lists these materials as not assessable.'),
    n_ceramic=n_cer, n_glass=n_glass, n_polymer=n_pol,
    n=len(mats), n_by_source=dict(collections.Counter(m['src'] for m in mats)),
    n_kic=sum('kic' in m['props'] for m in mats), n_kic_rows=len(KREC), n_kic_al_tables=n_al,
    dropped={k: dict(n=len(v), items=v) for k, v in dropped.items()},
    units=dict(ksi_to_MPa=KSI, lb_in3_to_g_cm3=LBIN3, ksi_sqrt_in_to_MPa_sqrt_m=KSIIN),
    tools=dict(pdftotext=subprocess.run(['pdftotext', '-v'], capture_output=True).stderr.decode().split('\n')[0]),
    sources=dict(
        mil=dict(cite='MIL-HDBK-5J, Metallic Materials and Elements for Aerospace Vehicle Structures, U.S. Department of Defense, 31 January 2003', licence='U.S. Government work; Distribution Statement A: approved for public release, distribution is unlimited',
                 url=PIN['milhdbk5j/MIL_HDBK_5J.pdf'][1], file='raw/design/milhdbk5j/MIL_HDBK_5J.pdf', sha256=PIN['milhdbk5j/MIL_HDBK_5J.pdf'][0],
                 note='superseded by MMPDS; minimum design allowables (2003, superseded); KIc values are "for information only"; one material per design table, lo/hi span all columns of the table'),
        tilit=dict(cite='C. A. F. Salvador, E. L. Maia, F. H. da Costa, J. D. Escobar, J. P. de Oliveira, A compilation of experimental data on the mechanical properties and microstructural features of Ti-alloys (2021)',
                   licence='CC BY 4.0', url='https://doi.org/10.5281/zenodo.5727737', file='raw/design/zenodo_ti/dax-ti-static.csv', sha256=PIN['zenodo_ti/dax-ti-static.csv'][0],
                   note='one published measurement per alloy, DOI per row; density is not in the source and is estimated here'),
        wood=dict(cite='Forest Products Laboratory, Wood handbook: wood as an engineering material, General Technical Report FPL-GTR-282, USDA Forest Service, 2021, chapter 5, Table 5-3a',
                  licence='U.S. Government publication (USDA Forest Service); no copyright notice', url=PIN['wood_handbook/chapter_05_fpl_gtr282.pdf'][1],
                  file='raw/design/wood_handbook/chapter_05_fpl_gtr282.pdf', sha256=PIN['wood_handbook/chapter_05_fpl_gtr282.pdf'][0],
                  note='species averages of clear straight-grained specimens at 12% moisture content, along the grain; U.S.-grown species only'),
        nuss=dict(cite='P. Nuss, M. J. Eckelman, Life cycle assessment of metals: a scientific synthesis, PLoS ONE 9(7), e101298 (2014), Table S38', licence='CC BY 4.0',
                  url='https://doi.org/10.1371/journal.pone.0101298', file='raw/design/nuss_eckelman/pone.0101298.s001', sha256=PIN['nuss_eckelman/pone.0101298.s001'][0],
                  note='cradle-to-gate, 2008 production; the row labelled with the bare element symbol (primary production) where one exists, else the supply-weighted TOTAL row, which is primary production when all its routes are primary and a supply mix when they include secondary routes or the element has no route rows; every value says which (lca: primary | supply_mix)'),
        nistox=dict(cite='Munro 2004 (J. Res. NIST 109: 497), R. G. Munro, Analytical representations of elastic moduli data with simultaneous dependence on temperature and porosity, Journal of Research of the National Institute of Standards and Technology 109, 497-503 (2004), Table 1',
                    licence='U.S. Government work, public domain in the United States (Journal of Research of NIST)', url='https://doi.org/10.6028/jres.109.036', file='raw/design/' + OXF, sha256=PIN[OXF][0],
                    note='zero-porosity, 0 °C fit parameters for polycrystalline oxide ceramics (fitted to the data compiled in NISTIR 6853); density is the theoretical single-crystal density; shear modulus is derived here from E0 and B0 and labelled estimate; rows with approximate (braced) E0 or without a density are left out'),
        nisttib2=dict(cite='Munro 2000 (J. Res. NIST 105: 709), R. G. Munro, Material properties of titanium diboride, Journal of Research of the National Institute of Standards and Technology 105, 709-720 (2000), Table 1',
                      licence='U.S. Government work, public domain in the United States (Journal of Research of NIST)', url='https://doi.org/10.6028/jres.105.057', file='raw/design/' + TBF, sha256=PIN[TBF][0],
                      note='evaluated trend values at 20 °C for one specification of polycrystalline TiB2; ur_pct is the relative standard uncertainty printed in the table'),
        arlglass=dict(cite='ARL-TR-8187 (Cachiaras et al. 2017), A. Cachiaras, L. Gilde, J. J. Swab, P. J. Patel, G. D. Quinn, Soda-lime-silicate float glass: a property comparison, US Army Research Laboratory technical report ARL-TR-8187 (October 2017), Table 1',
                      licence='U.S. Army Research Laboratory report; "Approved for public release; distribution is unlimited."', url=PIN[GLF][1], file='raw/design/' + GLF, sha256=PIN[GLF][0],
                      note='three low-iron float glasses measured side by side; flexure strength is equibiaxial (ring-on-ring) on as-received surfaces, tin and air side served as a range; the strength rows are headed GPa in the table and are read as MPa (see the value note)'),
        polcern=dict(cite='Gaarud et al. 2024 (Polymers 16: 1287), A. Gaarud, C. Scheuerlein, D. M. Parragh, S. Clement, J. Bertsch, C. Urscheler, R. Piccin, F. Ravotti, G. Pezzullo, R. Lach, Fracture toughness, radiation hardness, and processibility of polymers for superconducting magnets, Polymers 16, 1287 (2024), Tables 1 and 2',
                     licence='CC BY 4.0', url='https://doi.org/10.3390/polym16091287', file='raw/design/' + F1, sha256=PIN[F1][0],
                     note='measured at 23 °C on 4 mm plates; epoxy systems are named as in the source; K_Q is served as K_Ic only where the source states that the plane-strain criterion is met; values printed with "~" are left out'),
        polscr=dict(cite='Germann et al. 2022 (Polymers 14: 1016), J. Germann, T. Bensing, M. Moneke, Correlation between scratch behavior and tensile properties in injection molded and extruded polymers, Polymers 14, 1016 (2022), Table 1',
                    licence='CC BY 4.0', url='https://doi.org/10.3390/polym14051016', file='raw/design/' + F2, sha256=PIN[F2][0],
                    note='ISO 527 tensile tests on injection-moulded type 1A bars of five named grades; no density in the source, so these materials are absent from every chart and index that needs density'),
        polth=dict(cite='Danilov et al. 2026 (Polymers 18: 2972), V. Danilov, V. Vesnin, V. Telekh, A. Skriabin, D. Kondratovich, M. Gembar, Commercial technical polymers: relations between structure and thermal properties, Polymers 18, 2972 (2026), Tables 1, 3 and 7',
                   licence='CC BY 4.0', url='https://doi.org/10.3390/polym18232972', file='raw/design/' + F3, sha256=PIN[F3][0],
                   note='commercial rods, several of unstated grade; density of a single specimen; laser-flash thermal conductivity; only the "Experiment" columns are read, a value more than 25 % away from the literature value printed beside it is flagged'),
        rm8456=dict(cite='NIST RM 8456 (Report of Investigation), National Institute of Standards and Technology, Report of Investigation, Reference Material 8456, Ultra High Molecular Weight Polyethylene (12 June 2012), Table 1',
                    licence='U.S. Government document issued by NIST; no copyright notice (testing was done by a guest researcher at NIST: see docs/DATA_LICENCES_design.md)', url=PIN[F4][1], file='raw/design/' + F4, sha256=PIN[F4][0],
                    note='reference (not certified) values with expanded uncertainties; the density printed in its Table 2 is manufacturer information and is not used'),
        elem=dict(cite='COMPASS Explorer ashby_elements.json (pymatgen periodic-table compilation)', licence='pymatgen is MIT-licensed; see the Data page', url='./data/ashby_elements.json',
                  file='public/data/ashby_elements.json', sha256=sha(AE_FILE), note='sha256 is of the file as read at build time (it is rebuilt with the site); atomic masses from pymatgen')),
    nuss_rows={e: dict(form=n['form'], kind=n['kind'], row=n['row'], label=n['label']) for e, n in NUSS.items()},
)
out = ROOT / 'public/data/engmat.json'
json.dump(dict(meta=meta, materials=mats), open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'engmat.json: {len(mats)} materials', dict(cnt), '| KIc on', meta['n_kic'], '| dropped', {k: len(v) for k, v in dropped.items()}, f'| {out.stat().st_size / 1e3:.0f} kB')
