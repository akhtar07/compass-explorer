#!/usr/bin/env python3
"""verify_cost.py -- independent re-derivation of every value in public/data/cost.json.

Does not import or reuse build_cost.py.  Differences of method:
 * the USGS csv is read with csv.reader by column position and indexed by record number; a served price is traced
   through the record number it names, and the record must be a Price statistic whose text names the element;
 * the price unit is recognised from the words of the row (unit column and description) by this script's own
   scanner, with the unit factors typed in again here (grams);
 * the year rule is re-applied to all records of the same series; the "first listed series" rule is checked on the
   record numbers of the alternatives;
 * compound formulas go through a separate character scanner; the accepted compound of each element is stated again
   here; mass fractions use the atomic masses of public/data/elements.json; the tungsten conversion is also checked
   against the kilograms of tungsten per metric ton unit that USGS prints in its own note;
 * rounding to two significant figures uses decimal arithmetic, not a format string;
 * the rupee rate is recomputed from the FRED csv by plain string splitting;
 * every material estimate is recomputed from the compositions of engmat.json; the records that must have none are checked;
 * the tiers of the MIL-HDBK-5J records without a composition are decided again here: the handbook is extracted a second
   time with pdftotext in reading-order mode (the builder uses -layout); alloy names are parsed by a character scanner
   (not the builder's regular expressions); composition sentences are found by walking the words around every "percent"
   (ranges and limits rejected), the additions named in the first sentence of a section by a token walk; the balance
   element, the carbon rule, the lower bounds, the base-metal eligibility and the reason for "no estimate" are re-derived;
 * src/lib/cost.js (what the browser runs) is called through scripts/cost_harness.mjs and compared with this script's
   own arithmetic: element prices, compositions in atomic and mass fractions, lower bounds, part cost, the cost axis
   laid over engmat.json, the cost objective of the designer;
 * steel product prices (U.S. Census Bureau FT-900A): the builder reads the exhibit spreadsheets, this script reads the
   PRINTED report (pdftotext -layout of the pinned PDF), takes the annual 2025 pair by position among the twelve numbers of
   a row, restates which exhibit stands for which steel class and which rows are semifinished, recomputes the unit value in
   grams and dollars, and checks the cells the builder names by reading the sheet XML of the zip directly (no spreadsheet
   library); the three steel types must add up to Exhibit 1 and the prices must lie between scrap and stainless;
 * the placement of a steel record in handbook section 2.2 or 2.3 is decided again: by table number, and for a fracture
   record by the SPECIFICATION index of Appendix B (the builder uses the alloy index, another table on other pages);
 * the iron balance of a steel (name and text tiers) is priced here at the carbon steel product price, the element iron
   and every other composition at the scrap price.
--mutate: every listed perturbation of cost.json (in memory) must be caught.

Writes public/data/cost_verify.json; exit 1 on any mismatch.  Run with python -I.
"""
import csv, json, sys, re, hashlib, copy, datetime, subprocess, tempfile, shutil, math, collections, zipfile, io
from decimal import Decimal, ROUND_HALF_EVEN
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'public/data'
SHA = {'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv': '582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5',
       'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.xml': '0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a',
       'raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv': 'fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c',
       'raw/cost/census_ft900a/steelf-excel_2512.zip': 'ceb038fb4dc9173e610665b498db3796759811783235a7f92898a3fe129d55ce',
       'raw/cost/census_ft900a/steelf_2512.pdf': '8184c28cad27dd02c84f807733aee0506966f27c046359abe485ddfcc07d6832',
       'raw/design/milhdbk5j/MIL_HDBK_5J.pdf': 'a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c'}
LABEL = 'raw-material estimate: element prices only, excludes melting, alloying, processing, scrap and margin'
G_LB, G_TROY, G_T, G_MTU = 453.59237, 31.1034768, 1.0e6, 1.0e4          # grams
US_NAME = {'Aluminium': 'Aluminum', 'Caesium': 'Cesium'}
ALIAS = {'Fe': ['iron']}
# compound whose price stands for the element (stated again here, independently of the builder)
COMPOUND = {'Li': ('Li2CO3', 'carbonate'), 'Mn': ('Mn', 'manganese content'), 'Ta': ('Ta2O5', 'Ta2O5'), 'W': ('WO3', 'trioxide'), 'V': ('V2O5', 'pentoxide'),
            'Ce': ('CeO2', 'oxide'), 'Pr': ('Pr6O11', 'oxide'), 'Tb': ('Tb4O7', 'oxide')}
SESQUI = ['La', 'Nd', 'Sm', 'Eu', 'Gd', 'Dy', 'Ho', 'Er', 'Yb', 'Lu']
for s in SESQUI: COMPOUND[s] = (s + '2O3', 'oxide')
# which price series of which chapter stands for an element: stated again here. Exactly one Price series of the chapter may
# contain the phrase (in "commodity | description"), and it must be the served record.
PICK = {'Al': ('ALUMINUM', 'ingot'), 'Sb': ('ANTIMONY', 'metal'), 'As': ('ARSENIC', 'metal'), 'Be': ('BERYLLIUM', 'master alloy'), 'Bi': ('BISMUTH', 'Price, average'),
        'Cd': ('CADMIUM', 'metal'), 'Cs': ('CESIUM', '99.8% (metal basis) cesium'), 'Cr': ('CHROMIUM', 'Chromium metal'), 'Co': ('COBALT', 'U.S. spot'), 'Cu': ('COPPER', 'U.S. producer'),
        'Ga': ('GALLIUM', 'unit value of imports'), 'Ge': ('GERMANIUM', 'Germanium metal'), 'Au': ('GOLD', 'troy ounce'), 'In': ('INDIUM', 'U.S. warehouse'),
        'Fe': ('IRON AND STEEL SCRAP', 'heavy melting'), 'Pb': ('LEAD', 'North American'), 'Li': ('LITHIUM', 'lithium carbonate'), 'Mg': ('MAGNESIUM METAL', 'U.S. spot'),
        'Mn': ('MANGANESE', 'metric ton unit'), 'Hg': ('MERCURY', 'unit value of imports'), 'Mo': ('MOLYBDENUM', 'Price, average'), 'Ni': ('NICKEL', 'Dollars per metric ton'),
        'Nb': ('NIOBIUM (COLUMBIUM)', 'ferroniobium'), 'Re': ('RHENIUM', 'Metal, 99'), 'Rb': ('RUBIDIUM', '99.75% (metal basis) rubidium'), 'Sc': ('SCANDIUM', 'Scandium metal'),
        'Se': ('SELENIUM', ': United States'), 'Si': ('SILICON', ': Silicon metal'), 'Ag': ('SILVER', 'bullion'), 'S': ('SULFUR', 'elemental sulfur'), 'I': ('IODINE', 'crude iodine'),
        'Ta': ('TANTALUM', 'Ta2O5'), 'Te': ('TELLURIUM', ': United States'), 'Tl': ('THALLIUM', 'metal'), 'Sn': ('TIN', 'New York dealer'),
        'Ti': ('TITANIUM AND TITANIUM DIOXIDE', 'Titanium sponge metal'), 'W': ('TUNGSTEN', 'tungsten trioxide'), 'V': ('VANADIUM', 'vanadium pentoxide'), 'Y': ('YTTRIUM', 'Yttrium metal'),
        'Zn': ('ZINC', 'North American'), 'Zr': ('ZIRCONIUM AND HAFNIUM', 'Zirconium, sponge'), 'Hf': ('ZIRCONIUM AND HAFNIUM', 'Hafnium, unwrought')}
for s, nm in (('Pd', 'Palladium'), ('Pt', 'Platinum'), ('Ir', 'Iridium'), ('Rh', 'Rhodium'), ('Ru', 'Ruthenium')): PICK[s] = ('PLATINUM-GROUP METALS', ': ' + nm)
for s, nm in (('La', 'Lanthanum'), ('Ce', 'Cerium'), ('Pr', 'Praseodymium'), ('Nd', 'Neodymium'), ('Sm', 'Samarium'), ('Eu', 'Europium'), ('Gd', 'Gadolinium')): PICK[s] = ('RARE EARTHS', f': {nm} oxide')
for s, nm in (('Tb', 'Terbium'), ('Dy', 'Dysprosium'), ('Ho', 'Holmium'), ('Er', 'Erbium'), ('Yb', 'Ytterbium'), ('Lu', 'Lutetium')): PICK[s] = ('RARE EARTHS (Heavy)', f': {nm} oxide')

EL = json.load(open(DATA / 'elements.json'))
ENG = json.load(open(DATA / 'engmat.json'))
AW = {s: e['MAGPIE_AtomicWeight'] for s, e in EL.items() if e.get('MAGPIE_AtomicWeight') is not None}


def sig2(x):
    if x == 0: return 0.0
    d = Decimal(repr(float(x))); q = Decimal(1).scaleb(d.adjusted() - 1)
    return float(d.quantize(q, rounding=ROUND_HALF_EVEN))


def near(a, b, tol=1e-6): return isinstance(a, (int, float)) and isinstance(b, (int, float)) and abs(a - b) <= tol * max(abs(a), abs(b), 1e-12)
def near2(a, b): return near(a, b, 1e-9) or (near(a, b, 0.06) and near(a, sig2(b * (1 + 1e-9)), 1e-9)) or near(a, sig2(b * (1 - 1e-9)), 1e-9)   # 2 s.f. value, tolerant of a half-way case


def scan_formula(f):
    """{'Ta': 2, 'O': 5} from 'Ta2O5' (character scanner)"""
    out, i = {}, 0
    while i < len(f):
        assert f[i].isupper(), f
        j = i + 1
        while j < len(f) and f[j].islower(): j += 1
        k = j
        while k < len(f) and f[k].isdigit(): k += 1
        out[f[i:j]] = out.get(f[i:j], 0) + (int(f[j:k]) if k > j else 1)
        i = k
    return out


def grams_per_unit(unit, detail):
    """(grams in the denominator of the price, dollars per printed currency unit)"""
    u, d = unit.lower(), detail.lower()
    if 'metric ton unit' in u or 'metric ton unit' in d: return G_MTU, 1.0
    if 'troy ounce' in u: return G_TROY, 1.0
    if 'cents per pound' in u: return G_LB, 0.01
    if 'per pound' in u: return G_LB, 1.0
    if 'per kilogram' in u: return 1000.0, 1.0
    if 'per metric ton' in u: return G_T, 1.0
    if u.strip() == 'dollars per gram': return 1.0, 1.0
    return None, None


def number(v):
    v = v.strip()
    return float(v.replace(',', '')) if re.fullmatch(r'[0-9][0-9,]*(\.[0-9]+)?', v) else None


# ---- steel product prices: the printed FT-900A report, read here by position
C_ZIP, C_PDF = 'raw/cost/census_ft900a/steelf-excel_2512.zip', 'raw/cost/census_ft900a/steelf_2512.pdf'
V_YEAR = 2025
# which exhibit stands for which steel class (stated again here), and the handbook section that takes it
V_PRODUCT = {'carbon_steel': ('1c', 'Carbon (Non-Alloy) Steel Products', '2.2'), 'alloy_steel': ('1a', 'Alloy Steel Products', '2.3')}
V_STEEL_BASE = 'carbon_steel'
V_SEMI = ('ingots', 'blooms')                                # a row whose label starts with one of these is semifinished
V_XLSX = {'1': 'steel1f.xlsx', '1a': 'steel1af.xlsx', '1b': 'steel1bf.xlsx', '1c': 'steel1cf.xlsx'}


def census_pdf():
    """{exhibit: (title, {label: [12 numbers]})} for Exhibits 1, 1a, 1b, 1c of the printed report; the twelve numbers of a row are
    quantity, value for: the month, the month before, the two same months a year earlier, the annual total, the annual total a year earlier"""
    txt = subprocess.run(['pdftotext', '-layout', str(ROOT / C_PDF), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
    out = {}
    for pg in txt.split('\f'):
        L = [ln.strip() for ln in pg.split('\n') if ln.strip()]
        k = next((i for i, ln in enumerate(L) if ln.startswith('Exhibit 1') and 'Imports For Consumption' in ln), None)
        if k is None: continue
        ex = L[k].split()[1].rstrip('.')
        assert ex in V_XLSX and ex not in out, ex
        assert L[k + 1].startswith('Quantity in metric tons/value in thousands of dollars'), L[k + 1]
        hd = next(ln for ln in L[k:k + 8] if 'Final' in ln and 'December' in ln)
        cols = [c for c in re.split(r'\s{2,}', hd)]
        assert cols[-2:] == [f'{V_YEAR} Final', f'{V_YEAR - 1} Final'] and len(cols) == 6, cols           # the last two pairs of a row are the annual totals, newest first
        assert any(ln.split()[-1] == 'Annual' for ln in L[k:k + 6])
        qv = next(ln.split() for ln in L[k:k + 12] if ln.split().count('Quantity') == 6)
        assert qv[-12:] == ['Quantity', 'Value'] * 6, qv
        rows = {}
        for ln in L[k + 2:]:
            t = ln.split(); m_ = 0
            while m_ < len(t) and (t[-1 - m_] == '(-)' or re.fullmatch(r'[0-9][0-9,]*', t[-1 - m_])): m_ += 1
            if m_ < 12 or m_ == len(t): continue
            assert m_ == 12, ln
            lab = ' '.join(t[:-12]); assert lab not in rows, lab
            rows[lab] = [0 if x == '(-)' else int(x.replace(',', '')) for x in t[-12:]]
        out[ex] = (L[k], rows)
    assert set(out) == set(V_XLSX), sorted(out)
    return out


def xlsx_cell(ex, ref):
    """value of one cell of the exhibit spreadsheet, read from the sheet XML (numbers only)"""
    with zipfile.ZipFile(ROOT / C_ZIP) as z:
        x = zipfile.ZipFile(io.BytesIO(z.read(V_XLSX[ex]))).read('xl/worksheets/sheet1.xml').decode('utf8')
    i = x.find(f'<c r="{ref}"')
    if i < 0: return None
    c = x[i:x.find('</c>', i)]
    if ' t="' in c.split('>')[0] or '<v>' not in c: return None
    return float(c.split('<v>')[1].split('<')[0])



# ---- raw files
RAWBAD = []
for f, h in SHA.items():
    p = ROOT / f
    if not p.exists(): RAWBAD.append(f'raw file missing: {f} (run scripts/fetch_cost_raw.sh)')
    elif hashlib.sha256(p.read_bytes()).hexdigest() != h: RAWBAD.append(f'sha256 mismatch: {f}')
if RAWBAD:
    print('FAIL'); [print('  ', b) for b in RAWBAD]; sys.exit(1)
CEN = census_pdf()


def census_price(ex, cols=(8, 9), semis=True):
    """(quantity in metric tons, value in thousand dollars, USD per kg) of an exhibit: total row less the semifinished rows; cols = positions of the quantity and value among the twelve numbers"""
    R = CEN[ex][1]; tot = [k for k in R if k.lower().startswith('total')]
    assert len(tot) == 1, tot
    semi = [k for k in R if k.lower().startswith(V_SEMI)]; assert len(semi) == 2, semi
    q = R[tot[0]][cols[0]] - (sum(R[k][cols[0]] for k in semi) if semis else 0)
    v = R[tot[0]][cols[1]] - (sum(R[k][cols[1]] for k in semi) if semis else 0)
    return q, v, (v * 1000.0) / (q * G_T / 1000.0), tot[0], semi
with open(ROOT / 'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv', encoding='cp1252', newline='') as fh:
    REC = list(csv.reader(fh))
H = {n: i for i, n in enumerate(REC[0])}
cCH, cCO, cCT, cST, cDE, cUN, cYR, cVA, cNO = (H[k] for k in ('MCS chapter', 'Commodity', 'Country', 'Statistics', 'Statistics_detail', 'Unit', 'Year', 'Value', 'Notes'))
def rec(n): return REC[n - 1] if isinstance(n, int) and 2 <= n <= len(REC) else None       # record number: header = 1
SER = collections.defaultdict(list)                                                           # series -> [(record number, record)]
for i, r in enumerate(REC[1:], start=2):
    if r[cST] == 'Price': SER[(r[cCH], r[cCO], r[cDE], r[cUN])].append((i, r))
FX = []
for ln in (ROOT / 'raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv').read_text().splitlines()[1:]:
    d, _, v = ln.partition(',')
    try: FX.append((d, float(v)))
    except ValueError: pass


# ---- MIL-HDBK-5J, second extraction (reading order), one token list per PDF page
_mil = subprocess.run(['pdftotext', str(ROOT / 'raw/design/milhdbk5j/MIL_HDBK_5J.pdf'), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
VPAGES = [pg.split() for pg in _mil.split('\f')]
squeeze = lambda t: ''.join(ch for ch in t if not ch.isspace() and ch not in '-‐‑–—')       # text without white space and hyphens
VSQ = [squeeze(' '.join(t)) for t in VPAGES]
VBASE = {'steel': 'Fe', 'al': 'Al', 'mg': 'Mg', 'cu': 'Cu', 'be': 'Be'}            # balance element: the metal of the handbook chapter
BASE_OK = {'al': 'Al', 'mg': 'Mg', 'be': 'Be'}                                      # families that may get a base-metal estimate
WORD2EL = {US_NAME.get(e['name'], e['name']).lower(): k for k, e in EL.items()}
WORD2EL['columbium'] = 'Nb'
V_DEAR = 10.0
TIER_KEYS = ('comp', 'name', 'text', 'base', 'product')


def lead_number(t):
    """('0.30', 'C') from '0.30C'; ('', 'Mo') from 'Mo'; None when the rest is not an element symbol"""
    i = 0
    while i < len(t) and (t[i].isdigit() or t[i] == '.'): i += 1
    num, sym = t[:i], t[i:]
    if sym not in AW: return None
    if num:
        try: float(num)
        except ValueError: return None
    return num, sym


def scan_name(name):
    """(wt.% {el: x}, [elements without an amount]) from the first word of an alloy name, or None (character scanner)"""
    w = name.split()[0] if name.split() else ''
    if w.endswith('PH') and w[:1].isdigit():
        a, _, b = w[:-2].partition('-')
        return ({'Cr': float(a), 'Ni': float(b)}, []) if a.isdigit() and b.isdigit() else None
    if w.startswith('PH') and w[2:3].isdigit():
        a, _, b = w[2:].partition('-'); t = lead_number(b)
        return ({'Cr': float(a), 'Ni': float(t[0])}, [t[1]]) if a.isdigit() and t and t[0].isdigit() else None
    parts = w.split('-')
    if len(parts) < 2: return None
    wt, bare = {}, []
    for q in parts:
        t = lead_number(q)
        if t is None or t[1] in wt or t[1] in bare: return None
        if t[0]: wt[t[1]] = float(t[0])
        else: bare.append(t[1])
    if not wt or set(wt) | set(bare) <= {'C'}: return None
    return wt, bare


def clean(t): return t.strip('.,;:()"“”—')
def is_num(t):
    try: float(t); return t[:1].isdigit()
    except ValueError: return False
def designation(t, prev):
    """an alloy designation token: letters + 3 to 5 digits (AF1410, C17200); bare digits only after 'Type'"""
    t = clean(t)
    if t.isdigit(): return t if prev == 'Type' and len(t) == 3 else None
    k = 0
    while k < len(t) and t[k].isupper(): k += 1
    return t if 1 <= k <= 2 and t[k:].isdigit() and 3 <= len(t[k:]) <= 5 else None


def find_statements():
    """{designation: (wt, page, section or None)}: composition sentences found by walking the words around "percent" """
    out, dup = {}, set()
    for pi, T in enumerate(VPAGES, start=1):
        items = []                                                   # (index of the number, wt, element, ok)
        for i, t in enumerate(T):
            if t != 'percent' or i == 0 or i + 1 >= len(T): continue
            num = T[i - 1].lstrip('(')
            j = i + 1
            if T[j] == '(nominal)': j += 1
            el = WORD2EL.get(clean(T[j]).lower()) if j < len(T) else None
            if not is_num(num) or el is None: continue
            limit = T[i - 2].lower() in ('to', 'than', 'about', 'approximately', 'maximum', 'minimum') if i >= 2 else False
            items.append((i - 1, float(num), el, not limit, j))
        groups = []
        for it in items:
            if groups and it[0] - groups[-1][-1][4] <= 3: groups[-1].append(it)
            else: groups.append([it])
        for g in groups:
            # a range in the same list ("7 to 9 percent cobalt", "less than 1 percent titanium") spoils the whole list
            a, b = g[0][0], g[-1][4]
            window = [x.lower() for x in T[max(0, a - 2):b + 1]]
            if not all(x[3] for x in g) or 'to' in window[2:] or 'than' in window: continue
            des = None
            for k in range(a - 1, max(-1, a - 10), -1):
                des = designation(T[k], T[k - 1] if k else '')
                if des: break
            if not des: continue
            wt = {}
            for _, x, el, _, _ in g:
                if el in wt: wt = None; break
                wt[el] = x
            if wt is None: continue
            sec = None
            if [clean(x) for x in T[b + 1:b + 6]] == ['are', 'presented', 'in', 'this', 'section']:
                heads = [T[k] for k in range(a) if T[k].count('.') == 3 and T[k].endswith('.0') and T[k + 1].lower().startswith('comments')]
                sec = heads[-1][:-2] if heads else None
            if des in out: dup.add(des)
            out[des] = (wt, pi, sec)
        # "2026 is a 4.0Cu-1.3Mg-0.60Mn aluminum alloy"
        for i, t in enumerate(T):
            if '-' not in t or i < 3 or i + 2 >= len(T) or T[i + 1] != 'aluminum' or T[i + 2] != 'alloy' or T[i - 2:i] != ['is', 'a']: continue
            q = [lead_number(x) for x in t.split('-')]
            d4 = ''.join(ch for ch in T[i - 3] if ch.isdigit())
            if any(x is None or not x[0] for x in q) or len({x[1] for x in q}) != len(q) or len(d4) != 4 or not T[i - 3].endswith(d4): continue
            if d4 in out: dup.add(d4)
            out[d4] = ({x[1]: float(x[0]) for x in q}, pi, None)
    return out, dup


def symbols(t):
    """['Zn', 'Mg'] from 'ZnMg'; [t] when t is not a run of capitalised one- or two-letter words"""
    out, i = [], 0
    while i < len(t):
        if not t[i].isupper(): return [t]
        j = i + 1
        if j < len(t) and t[j].islower(): j += 1
        out.append(t[i:j]); i = j
    return out if out and all(1 <= len(x) <= 2 for x in out) and ''.join(out) == t else [t]


def find_named():
    """{section: (elements named in the first sentence of its Comments and Properties paragraph, page)}"""
    out = {}
    for pi, T in enumerate(VPAGES, start=1):
        for i, t in enumerate(T[:-3]):
            if not (t.count('.') == 3 and t.endswith('.0') and T[i + 1].lower() == 'comments' and T[i + 3].lower() == 'properties'): continue
            sent, k = [], i + 4
            while k < len(T) and k < i + 80:
                sent.append(T[k]); k += 1
                if sent[-1].endswith('.') and not sent[-1][:-1].replace('.', '').isdigit(): break
            sent = [x.lstrip('—') for x in sent if x.strip('—')]
            joined, k = [], 0
            while k < len(sent):                                     # a chain broken at a line end: "Al-Zn-" + "Mg-Cu-Zr"
                x = sent[k]
                while x.endswith('-') and k + 1 < len(sent) and sent[k + 1][:1].isupper(): k += 1; x += sent[k]
                joined.append(x); k += 1
            els = None
            for x in joined:
                q = [y2 for y in clean(x).split('-') for y2 in symbols(y)]      # reading-order extraction drops the hyphen of a chain at a line end: "Al-ZnMg-Cu-Zr"
                if '-' in x and len(q) >= 2 and all(y in AW for y in q): els = q; break
            if els is None:
                low = [clean(x).lower() for x in joined]
                if 'containing' in low and any(x.endswith('-base') for x in low[:low.index('containing')]):
                    els = [WORD2EL[x] for x in low[low.index('containing') + 1:] if x in WORD2EL]
            if els is not None and t[:-2] not in out: out[t[:-2]] = (list(dict.fromkeys(els)), pi)
    return out


def spec_index():
    """{alloy name: set of sections} from the specification-ordered index of Appendix B (columns: Specification, Alloy Name, Form/Application, Section)"""
    lay = subprocess.run(['pdftotext', '-layout', str(ROOT / 'raw/design/milhdbk5j/MIL_HDBK_5J.pdf'), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
    out = collections.defaultdict(set)
    for pg in lay.split('\f'):
        L = pg.split('\n')
        if not any(re.split(r'\s{2,}', ln.strip()) == ['Specification', 'Alloy Name', 'Form/Application', 'Section'] for ln in L): continue
        for ln in L:
            c = re.split(r'\s{2,}', ln.strip())
            if len(c) == 4 and c[3].count('.') == 2 and c[3].replace('.', '').isdigit(): out[c[1]].add(c[3])
    return out


V_SPEC = spec_index()
V_HEAD = {}                                                   # '2.2' -> words of the section heading, from the reading-order text
for T_ in VPAGES:
    for i_, t_ in enumerate(T_[:-3]):
        if t_ in ('2.2', '2.3') and T_[i_ + 1].isupper() and T_[i_ + 2] == 'STEELS' and t_ not in V_HEAD: V_HEAD[t_] = T_[i_ + 1]


def steel_place(m):
    """two-level handbook section of a steel record: from its table number, or (fracture records) from the specification index"""
    i = m['id']
    if i.startswith('mil:'): return '.'.join(i[4:].split('.')[:2])
    hit = [a for a in V_SPEC if (m['name'] + ' ').startswith(a + ' ')]
    if not hit: return None
    two = {'.'.join(x.split('.')[:2]) for x in V_SPEC[max(hit, key=len)]}
    return two.pop() if len(two) == 1 else None


V_STATE, V_DUP = find_statements()
V_NAMED = find_named()


def harness(calls, datadir=None):
    a = ['node', str(ROOT / 'scripts/cost_harness.mjs')] + ([str(datadir)] if datadir else [])
    p = subprocess.run(a, input=json.dumps(calls), capture_output=True, text=True, cwd=ROOT)
    if p.returncode: raise RuntimeError(p.stderr[-800:])
    return json.loads(p.stdout)


def run_all(J, js=True):
    bad, n = [], collections.Counter()
    def chk(ok, msg):
        n['checks'] += 1
        if not ok: bad.append(msg)
    meta, E, MAT = J['meta'], J['elements'], J['materials']
    # ---- A. exchange rate
    y = [v for d, v in FX if d[:4] == str(meta['fx']['year'])]
    mean = sum(y) / len(y)
    chk(meta['fx']['year'] == 2025, 'fx year')
    chk(meta['fx']['n_obs'] == len(y) == 250, f"fx n_obs {meta['fx']['n_obs']} vs {len(y)}")
    chk(near(meta['fx']['mean_raw'], mean, 1e-7), f"fx mean_raw {meta['fx']['mean_raw']} vs {mean}")
    chk(meta['fx']['mean'] == round(mean, 2), f"fx mean {meta['fx']['mean']} vs {round(mean, 2)}")
    chk([meta['fx']['latest_date'], meta['fx']['latest']] == list(FX[-1]), f"fx latest {meta['fx']['latest_date']} {meta['fx']['latest']} vs {FX[-1]}")
    rate = round(mean, 2)
    chk(f"INR at {rate:.2f} per USD" in meta['note'] and 'USGS MCS 2026' in meta['note'] and '2025' in meta['note'] and 'current prices vary' in meta['note'] and '—' not in meta['note']
        and f'unit values of U.S. imports {V_YEAR} (Census FT-900A)' in meta['note'], 'note text')
    chk(meta['label'] == LABEL, 'label text')
    lp = meta.get('label_product', '')
    chk(lp.startswith('product-price estimate') and 'Customs value' in lp and 'includes steelmaking and rolling' in lp and 'excludes U.S. import duties' in lp and '—' not in lp, 'label_product text')
    ls = meta.get('label_steel', '')
    chk(ls.startswith('raw-material estimate') and 'iron balance at a carbon steel product price' in ls and 'includes steelmaking and rolling' in ls and '—' not in ls, 'label_steel text')
    for k, f in (('usgs', 'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv'), ('fred', 'raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv'), ('census', C_ZIP)):
        chk(meta['sources'].get(k, {}).get('file') == f and meta['sources'][k]['sha256'] == SHA[f], f'source pin {k}')
    chk(meta['sources'].get('census', {}).get('pdf_file') == C_PDF and meta['sources']['census'].get('pdf_sha256') == SHA[C_PDF] and 'FT-900A' in meta['sources']['census'].get('cite', '')
        and 'December 2025' in meta['sources']['census']['cite'] and meta['sources']['census'].get('report') == f'FT-900A final report for December {V_YEAR}', 'census source')
    chk(meta['sources']['usgs']['doi'] == '10.5066/P1WKQ63T', 'usgs doi')
    # ---- B. element prices
    price = {}
    for s, e in E.items():
        n['elements'] += 1
        chk(s in AW, f'{s}: not an element of elements.json')
        row = e.get('row', {}); r = rec(row.get('n'))
        if r is None: bad.append(f'{s}: record {row.get("n")} not in the USGS file'); continue
        chk(r[cST] == 'Price' and r[cCT] == 'United States', f'{s}: record is not a U.S. price')
        for k, c in (('chapter', cCH), ('commodity', cCO), ('detail', cDE), ('unit', cUN), ('value', cVA), ('notes', cNO)):
            chk(row.get(k) == r[c], f'{s}: row.{k} {row.get(k)!r} vs raw {r[c]!r}')
        name = US_NAME.get(EL[s]['name'], EL[s]['name']).lower()
        text = ' '.join((r[cCH], r[cCO], r[cDE])).lower()
        chk(any(w in text for w in [name] + ALIAS.get(s, [])), f'{s}: the record does not name {name}')
        if s not in PICK: bad.append(f'{s}: the verifier has no series stated for this element')
        else:
            hit = [k for k in SER if k[0] == PICK[s][0] and PICK[s][1] in f'{k[1]} | {k[2]}']
            chk(len(hit) == 1 and hit[0] == (r[cCH], r[cCO], r[cDE], r[cUN]), f'{s}: the served record is not the series the verifier picks ({PICK[s][1]!r}: {len(hit)} match)')
        # year rule: the latest year of the series that has a plain number
        ser = SER[(r[cCH], r[cCO], r[cDE], r[cUN])]
        yrs = {int(x[cYR]): number(x[cVA]) for _, x in ser if x[cYR].isdigit()}
        if not yrs: bad.append(f'{s}: record {row.get("n")} is not part of a price series'); continue
        good = max((yy for yy, v in yrs.items() if v is not None), default=None)
        chk(e.get('year') == good == int(r[cYR]), f"{s}: year {e.get('year')} vs latest numeric {good} (record {r[cYR]})")
        chk(('year_note' in e) == (good != max(yrs)), f'{s}: year_note')
        chk(e.get('usgs_estimated') == r[cNO].lstrip().startswith('Estimated'), f'{s}: usgs_estimated')
        v = number(r[cVA]); g, cur = grams_per_unit(r[cUN], r[cDE])
        if v is None or g is None: bad.append(f'{s}: value {r[cVA]!r} or unit {r[cUN]!r} not readable'); continue
        chk(near(e.get('kg_per_unit'), g / 1000.0, 1e-12), f"{s}: kg_per_unit {e.get('kg_per_unit')} vs {g / 1000.0}")
        chk(('metric ton unit' in e.get('unit_used', '')) == (g == G_MTU) and (g == G_MTU or e.get('unit_used') == r[cUN].strip()), f"{s}: unit_used {e.get('unit_used')!r}")
        p = v * cur / (g / 1000.0)
        kind = e.get('kind')
        chk(kind in meta['kinds'], f'{s}: kind {kind}')
        chk(e.get('estimate') == (kind != 'metal'), f'{s}: estimate flag')
        chk((kind == 'contained') == (s in COMPOUND) == ('formula' in e), f'{s}: kind {kind} against the compound table of the verifier')
        if s in COMPOUND:
            f, word = COMPOUND[s]
            chk(e.get('formula') == f, f"{s}: formula {e.get('formula')} vs {f}")
            chk(word.lower() in r[cDE].lower(), f'{s}: the record does not say "{word}"')
            at = scan_formula(f); w = at[s] * AW[s] / sum(k * AW[x] for x, k in at.items())
            chk(isinstance(e.get('mass_fraction'), float) and abs(e['mass_fraction'] - w) < 6e-7, f"{s}: mass_fraction {e.get('mass_fraction')} vs {w}")
            if s == 'W':     # USGS: "A metric ton unit of tungsten trioxide contains 7.93 kilograms of tungsten."
                mm = re.search(r'contains ([0-9.]+) kilograms of tungsten', r[cNO])
                chk(bool(mm) and abs(float(mm.group(1)) - 10 * w) < 0.006, f'W: 10 kg x {w} against the USGS note')
            p = p / w
        else:
            chk('mass_fraction' not in e, f'{s}: mass_fraction without a compound')
        if kind != 'metal': chk(bool(e.get('why')), f'{s}: an estimate without a stated reason')
        if kind == 'lab': chk('ampoule' in r[cDE], f'{s}: lab kind without an ampoule record')
        if kind == 'metal': chk(not any(w in r[cDE].lower() for w in ('oxide', 'carbonate', 'ferro', 'alloy', 'ore', 'scrap', 'ampoule')) or s in ('S',), f'{s}: metal kind but the record names another form')
        chk(near(e.get('usd_kg_raw'), p, 2e-6), f"{s}: usd_kg_raw {e.get('usd_kg_raw')} vs {p}")
        chk(near2(e.get('usd_kg'), p), f"{s}: usd_kg {e.get('usd_kg')} vs {sig2(p)}")
        chk(near2(e.get('inr_kg'), p * rate), f"{s}: inr_kg {e.get('inr_kg')} vs {sig2(p * rate)}")
        price[s] = p
        for a in e.get('alt', []):
            n['alts'] += 1
            ar = rec(a.get('n'))
            if ar is None or ar[cST] != 'Price' or ar[cCH] != r[cCH]: bad.append(f'{s}: alt record {a.get("n")}'); continue
            chk([a['detail'], a['unit'], a['value'], a['year']] == [ar[cDE], ar[cUN], ar[cVA], int(ar[cYR])], f'{s}: alt text')
            ag, ac = grams_per_unit(ar[cUN], ar[cDE]); av = number(ar[cVA])
            chk(av is not None and ag and near2(a['usd_kg'], av * ac / (ag / 1000.0)), f'{s}: alt usd_kg')
            first = min(i for i, _ in SER[(ar[cCH], ar[cCO], ar[cDE], ar[cUN])])
            chk(min(i for i, _ in ser) < first or s == 'Cr', f'{s}: the served series is not listed before alt record {a["n"]}')
    # every element that has its own MCS chapter with a numeric price is either served or has a stated reason
    chapters = {k[0] for k, v in SER.items() if any(number(x[cVA]) is not None for _, x in v)}
    for s, e in EL.items():
        nm = US_NAME.get(e['name'], e['name']).upper()
        if any(c == nm or c.startswith(nm + ' ') for c in chapters) and s not in E:
            chk(s in meta.get('absent_why', {}), f'{s}: USGS has a {nm} price chapter, the element is neither served nor explained')
    chk(not set(meta.get('absent_why', {})) & set(E), 'absent_why names a served element')
    # ---- C. counts
    chk(meta['n_elements'] == len(E), 'n_elements')
    chk(meta['n_by_kind'] == dict(collections.Counter(e['kind'] for e in E.values())), 'n_by_kind')
    hd = [s for s, e in EL.items() if e.get('has_data')]
    chk(meta['n_has_data'] == len(hd) and meta['n_has_data_priced'] == sum(1 for s in hd if s in E) and meta['has_data_unpriced'] == sorted(s for s in hd if s not in E), 'has_data coverage')
    chk(meta['n_usgs_estimated'] == sum(1 for e in E.values() if e['usgs_estimated']), 'n_usgs_estimated')
    # ---- C2. steel product prices from the printed FT-900A report
    PR = meta.get('products', {})
    chk(set(PR) == set(V_PRODUCT), f'products {sorted(PR)}')
    pprice = {}
    for ex in ('1', '1a', '1b', '1c'): chk(len(CEN[ex][1]) >= 20, f'Exhibit {ex}: {len(CEN[ex][1])} rows read')
    for c in range(12):
        # exact in the annual pair that is used; the report warns that details may not equal totals due to rounding (seen: 1 or 2 units in monthly numbers)
        chk(abs(sum(census_price(ex, (c, c), semis=False)[0] for ex in ('1a', '1b', '1c')) - census_price('1', (c, c), semis=False)[0]) <= (0 if c in (8, 9) else 3), f'Exhibits 1a + 1b + 1c do not add up to Exhibit 1 (number {c + 1} of the total row)')
    scrap = price.get('Fe'); stainless = census_price('1b')[2]
    for k, (ex, title, _sec) in V_PRODUCT.items():
        P = PR.get(k)
        if not isinstance(P, dict): bad.append(f'product {k} missing'); continue
        n['products'] += 1
        q, v, p, tot, semi = census_price(ex)
        chk(CEN[ex][0] == f'Exhibit {ex}. U.S. Imports For Consumption of {title}' == P.get('title') and P.get('exhibit') == ex and P.get('member') == V_XLSX[ex], f'{k}: exhibit {P.get("exhibit")} {P.get("title")!r}')
        chk(P.get('year') == V_YEAR and P.get('column') == f'Annual, {V_YEAR} Final' and P.get('quantity_unit') == 'metric tons' and str(P.get('value_unit', '')).startswith('thousands of dollars'), f'{k}: year / column / units')
        chk(P.get('quantity') == q and P.get('value') == v, f"{k}: quantity {P.get('quantity')} value {P.get('value')} vs {q} {v} of the printed report")
        T0 = P.get('total', {}); X0 = P.get('excluded', [])
        chk(T0.get('label') == tot and T0.get('quantity') == CEN[ex][1][tot][8] and T0.get('value') == CEN[ex][1][tot][9], f'{k}: total row')
        chk([x.get('label') for x in X0] == semi and all(x.get('quantity') == CEN[ex][1][x['label']][8] and x.get('value') == CEN[ex][1][x['label']][9] for x in X0 if x.get('label') in CEN[ex][1]), f'{k}: semifinished rows {[x.get("label") for x in X0]} vs {semi}')
        for blk in [T0] + X0:                                    # the named cells of the spreadsheet hold the printed numbers
            cells = blk.get('cells', [None, None])
            chk(len(cells) == 2 and xlsx_cell(ex, cells[0]) == blk.get('quantity') and xlsx_cell(ex, cells[1]) == blk.get('value') and re.fullmatch(r'[A-Z]+%d' % blk.get('row', -1), str(cells[0])) is not None, f"{k}: cells {cells} of {V_XLSX[ex]} do not hold {blk.get('quantity')} / {blk.get('value')}")
        chk(near(P.get('usd_kg_raw'), p, 2e-6) and near2(P.get('usd_kg'), p) and near2(P.get('inr_kg'), p * rate), f"{k}: usd_kg_raw {P.get('usd_kg_raw')} vs {p}")
        pa = census_price(ex, semis=False)[2]; A = P.get('alt', {}).get('all_products', {})
        chk(near(A.get('usd_kg_raw'), pa, 2e-6) and near2(A.get('usd_kg'), pa), f"{k}: alt all_products {A.get('usd_kg_raw')} vs {pa}")
        f_ = str(P.get('form', ''))
        chk('unit value of U.S. imports' in f_ and str(V_YEAR) in f_ and 'not a mill quote' in f_ and str(P.get('trade_class')) in f_ and '—' not in f_, f'{k}: form text')
        chk(scrap is not None and scrap < p < stainless, f'{k}: {p} USD/kg is not between scrap iron ({scrap}) and the stainless unit value ({stainless})')
        pprice[k] = p
    chk(len(pprice) == 2 and pprice.get('carbon_steel', 9) < pprice.get('alloy_steel', 0), 'carbon steel is not cheaper than alloy steel')
    chk(meta.get('steel_base') == V_STEEL_BASE, 'steel_base')
    chk(meta.get('steel_sections') == {sec: dict(product=k, heading=meta.get('steel_sections', {}).get(sec, {}).get('heading')) for k, (_, _, sec) in V_PRODUCT.items()}
        and all(V_HEAD.get(sec) and str(meta['steel_sections'][sec]['heading']).startswith(V_HEAD[sec] + ' STEELS') for sec in ('2.2', '2.3')) and V_HEAD.get('2.2') == 'CARBON' and V_HEAD.get('2.3') == 'LOW-ALLOY', f'steel_sections / handbook headings {V_HEAD}')
    if len(pprice) != 2: return bad, n
    sec2prod = {sec: k for k, (_, _, sec) in V_PRODUCT.items()}
    # ---- D. materials
    want = {}                                                        # id -> dict(raw, cov, lower, est, tier, comp)
    for m in ENG['materials']:
        c = m.get('comp')
        if not c or not any(s in price for s in c): continue
        raw = sum(w * price[s] for s, w in c.items() if s in price)
        un = sorted(s for s in c if s not in price)
        want[m['id']] = dict(raw=raw, cov=sum(w for s, w in c.items() if s in price), un=un, lower=bool(un), est=sorted(s for s in c if s in price and E[s]['kind'] != 'metal'), tier='comp', comp=c)
    none_want = {}
    chk(not V_DUP, f'two composition sentences for one designation: {sorted(V_DUP)}')
    for m in ENG['materials']:
        if m.get('comp') or m.get('src') != 'mil': continue
        i, fam = m['id'], m['family']; base = VBASE.get(fam); name = m['name']
        key = i.split(':', 1)[1] if i.startswith('mil:') else None
        sec = '.'.join(key.split('.')[:3]) if key else None
        nm = scan_name(name) if base else None
        st = []
        for des, (wt, pg, ssec) in V_STATE.items():
            j = name.find(des)
            named = j >= 0 and (j == 0 or not name[j - 1].isalnum()) and not name[j + len(des):j + len(des) + 1].isdigit() and name[j + len(des):j + len(des) + 1] != '.'
            if named or (ssec and ssec == sec): st.append((des, wt, pg))
        if nm or (st and base):
            chk(nm is not None or len(st) == 1, f'{i}: {len(st)} sentences apply')
            wt, bare = nm if nm else (dict(st[0][1]), [])
            folded = {}
            if base == 'Fe' and 'C' in wt: folded = {'C': wt.pop('C') / 100.0}
            comp = {s_: x / 100.0 for s_, x in wt.items()}
            comp[base] = 1.0 - sum(comp.values())
            pr = {s_: w for s_, w in comp.items() if s_ in price}
            un = sorted(s_ for s_ in comp if s_ not in price)
            bp = V_STEEL_BASE if (fam == 'steel' and base == 'Fe') else None          # the base of a steel is steel
            pb = pprice[bp] if bp else price[base]
            chk(all(s_ in price and price[s_] > pb for s_ in bare), f'{i}: an element named without an amount is not dearer than {base}: not a lower bound')
            want[i] = dict(raw=sum(w * (pb if s_ == base else price[s_]) for s_, w in pr.items()), cov=sum(pr.values()), un=un, lower=bool(un or bare), est=sorted(s_ for s_ in pr if E[s_]['kind'] != 'metal'),
                           tier='name' if nm else 'text', comp=comp, base=base, bare=bare, folded=folded, st=None if nm else st[0], name=name, key=key, bp=bp)
        elif fam in BASE_OK and m.get('base') == BASE_OK[fam] and BASE_OK[fam] in price:
            b = BASE_OK[fam]; nd = V_NAMED.get(sec)
            adds = [x for x in nd[0] if x != b] if nd else None
            dear = [x for x in (adds or []) if x in price and price[x] > V_DEAR * price[b]]
            want[i] = dict(raw=price[b], cov=1.0, un=[], lower=bool(dear), est=[b] if E[b]['kind'] != 'metal' else [], tier='base', base=b, adds=adds, dear=dear, page=nd[1] if nd else None, key=key)
        elif fam == 'steel' and steel_place(m) in sec2prod:
            sec2 = steel_place(m); pk = sec2prod[sec2]
            want[i] = dict(raw=pprice[pk], cov=1.0, un=[], lower=False, est=[], tier='product', base='Fe', product=pk, key=key, sec=sec2, name=name)
        else:
            none_want[i] = 'alloyed'
    chk(set(MAT) == set(want), f'materials: {sorted(set(MAT) ^ set(want))[:6]} differ (estimate served without a basis, or missing)')
    for i, w in want.items():
        d = MAT.get(i)
        if d is None: continue
        n['materials'] += 1; raw = w['raw']
        chk(d.get('tier') == w['tier'], f"{i}: tier {d.get('tier')} vs {w['tier']}")
        chk(near(d['usd_kg_raw'], raw, 2e-6), f"{i}: usd_kg_raw {d['usd_kg_raw']} vs {raw}")
        chk(near2(d['usd_kg'], raw) and near2(d['inr_kg'], raw * rate), f"{i}: usd_kg / inr_kg {d['usd_kg']} {d['inr_kg']} vs {sig2(raw)} {sig2(raw * rate)}")
        chk(near(d['covered'], w['cov'], 2e-6) and d['lower_bound'] == w['lower'] and d.get('unpriced', []) == w['un'] and d.get('est_els', []) == w['est'], f'{i}: coverage / lower bound / estimate elements')
        if w['tier'] == 'comp':
            chk(not any(k in d for k in ('comp', 'base', 'src', 'unquantified', 'folded', 'additions', 'dear')), f'{i}: tier comp carries fields of another tier'); continue
        n['tier_' + w['tier']] += 1
        src = d.get('src', {})
        chk(d.get('base') == w['base'] and src.get('kind') == w['tier'], f"{i}: base {d.get('base')} / src kind {src.get('kind')}")
        tab = f"Table {w['key']}," if w['key'] else 'Table '
        chk(d.get('base_product') == w.get('bp'), f"{i}: base_product {d.get('base_product')} vs {w.get('bp')}")
        chk(d.get('product') == w.get('product'), f"{i}: product {d.get('product')} vs {w.get('product')}")
        if w['tier'] == 'product':
            chk(src.get('section') == w['sec'] and src.get('heading') == meta['steel_sections'][w['sec']]['heading'] and bool(src.get('placed')), f'{i}: section {src.get("section")} vs {w["sec"]}')
            chk(not any(k in d for k in ('comp', 'unquantified', 'folded', 'additions', 'dear', 'unpriced', 'est_els')), f'{i}: product tier carries fields of another tier')
            if w['key']: chk(str(src.get('loc', '')).startswith(tab) and 'page' not in src, f'{i}: locator {src.get("loc")}')
            else:
                des = max((a for a in V_SPEC if (w['name'] + ' ').startswith(a + ' ')), key=len)
                pg = src.get('page')
                chk(isinstance(pg, int) and 0 < pg <= len(VSQ) and squeeze(des) in VSQ[pg - 1] and 'AlloyName' in VSQ[pg - 1] and des in str(src.get('placed')) and w['sec'] + '.' in str(src.get('placed')), f'{i}: placement {src.get("placed")!r} p. {pg}')
            continue
        if w['tier'] in ('name', 'text'):
            dc = d.get('comp', {})
            chk(set(dc) == set(w['comp']) and all(abs(dc[s_] - w['comp'][s_]) < 2e-6 for s_ in dc) and abs(sum(dc.values()) - 1) < 2e-6, f"{i}: comp {dc} vs {w['comp']}")
            chk(d.get('unquantified', []) == w['bare'], f"{i}: unquantified {d.get('unquantified')} vs {w['bare']}")
            df = d.get('folded', {})
            chk(set(df) == set(w['folded']) and all(abs(df[s_] - w['folded'][s_]) < 2e-6 for s_ in df), f"{i}: folded {df} vs {w['folded']}")
            chk('additions' not in d and 'dear' not in d, f'{i}: base-tier fields on a composition estimate')
            if w['tier'] == 'name':
                chk(src.get('name') == w['name'] and str(src.get('loc', '')).startswith(tab) and bool(src.get('rule')), f'{i}: name source {src}')
                chk(any(squeeze(w['name'].split()[0]) in VSQ[pg - 1] for pg in map(int, re.findall(r'\d+', (re.search(r'PDF p\. ([\d/]+)', src.get('loc', '')) or [0, ''])[1])) if 0 < pg <= len(VSQ)), f'{i}: the name is not printed on the page of its table')
            else:
                des, _, pg = w['st']
                chk(src.get('alloy') == des and src.get('page') == pg, f"{i}: sentence {src.get('alloy')} p. {src.get('page')} vs {des} p. {pg}")
                q = squeeze(str(src.get('quote', '')))
                chk(len(q) > 20 and q in VSQ[pg - 1] and squeeze(des) in q and 'percent' in q or (q in VSQ[pg - 1] and squeeze(des) in q and 'aluminumalloy' in q), f'{i}: the quoted sentence is not on PDF p. {pg}')
        else:
            chk(d.get('additions') == w['adds'] and d.get('dear', []) == w['dear'], f"{i}: additions {d.get('additions')} {d.get('dear')} vs {w['adds']} {w['dear']}")
            chk(not any(k in d for k in ('comp', 'unquantified', 'folded')) and str(src.get('loc', '')).startswith(tab), f'{i}: base-tier fields / locator')
            if w['adds'] is not None:
                q = squeeze(str(src.get('quote', '')))
                chk(src.get('page') == w['page'] and len(q) > 20 and q in VSQ[w['page'] - 1], f'{i}: the sentence naming the additions is not on PDF p. {w["page"]}')
            else: chk('page' not in src and 'quote' not in src, f'{i}: a sentence is quoted but the verifier finds no named additions')
    # no estimate: the stated reason
    chk(meta.get('none_why') == none_want, f"none_why differs: {sorted(set(meta.get('none_why', {}).items()) ^ set(none_want.items()))[:4]}")
    chk(set(meta.get('none_why_text', {})) == {'alloyed'}, 'none_why_text')
    # no steel product price in the USGS release (the only Price statistic of the chapter is an index): the steel price is the Census unit value
    steel = [k for k in SER if k[0] == 'IRON AND STEEL']
    chk(len(steel) == 1 and steel[0][3].strip() == 'index' and meta.get('steel_price', {}).get('found') is True and meta['steel_price'].get('source') == 'census' and 'index' in meta['steel_price'].get('usgs_checked', ''), f'steel price: {steel}')
    chk(not any(MAT.get(i) for i in none_want), 'an estimate is served for a record the verifier leaves without one')
    chk(meta.get('dear_factor') == V_DEAR, 'dear_factor')
    chk(set(meta.get('tiers', {})) == set(TIER_KEYS) and all(meta['tiers'][k].startswith('base-metal estimate: alloying additions not priced' if k == 'base' else 'product price: unit value of U.S. steel imports' if k == 'product' else 'composition estimate') for k in TIER_KEYS)
        and 'not a mill quote' in meta['tiers']['product'] and 'excludes U.S. import duties' in meta.get('tier_note', {}).get('product', '') and 'not as scrap' in meta.get('tier_note', {}).get('steel_base', '') and '—' not in json.dumps(meta['tiers'], ensure_ascii=False) + json.dumps(meta.get('tier_note', {}), ensure_ascii=False), 'tier labels')
    chk(meta.get('n_by_tier') == dict(collections.Counter(d.get('tier') for d in MAT.values())) and meta.get('n_value_by_tier') == dict(collections.Counter(d.get('tier') for d in MAT.values() if not d['lower_bound'])), 'n_by_tier')
    ft = collections.defaultdict(collections.Counter)
    for m in ENG['materials']:
        d = MAT.get(m['id']); ft[m['family']][(str(d.get('tier')) + ('_lower' if d['lower_bound'] else '')) if d else 'none'] += 1
    chk(meta.get('n_by_family_tier') == {f: dict(c) for f, c in ft.items()}, 'n_by_family_tier')
    chk(meta.get('mil', {}).get('sha256') == SHA['raw/design/milhdbk5j/MIL_HDBK_5J.pdf'], 'MIL-HDBK-5J pin')
    chk(meta['n_materials'] == len(MAT) and meta['n_materials_lower_bound'] == sum(1 for d in MAT.values() if d['lower_bound']) and meta['n_materials_full'] == sum(1 for d in MAT.values() if not d['lower_bound'])
        and meta['n_materials_with_comp'] == sum(1 for m in ENG['materials'] if m.get('comp')) and meta['n_materials_engmat'] == len(ENG['materials']), 'material counts')
    # ---- E. the functions the browser runs (src/lib/cost.js, src/lib/design.js) against this script's arithmetic
    if js and not bad:
        tmp = None
        if J is not SERVED:
            tmp = Path(tempfile.mkdtemp(prefix='costv_'))
            for f in ('elements.json', 'engmat.json'): (tmp / f).symlink_to(DATA / f)
            (tmp / 'cost.json').write_text(json.dumps(J))
        try:
            syms = sorted(price); un_s = [s for s in ('Ca', 'Na', 'Os', 'U') if s not in price]
            comps = [({'Ti': 90, 'Al': 6, 'V': 4}, 'wt'), ({'Ti': 0.9, 'Al': 0.06, 'V': 0.04}, 'at'), ({'Co': 1, 'Cr': 1, 'Fe': 1, 'Ni': 1, 'Mn': 1}, 'at'), ({'Al': 0.955, 'Cu': 0.045}, 'at'),
                     ({'Ti': 0.5, un_s[0]: 0.5}, 'at'), ({un_s[0]: 1}, 'at'), ({'Nb': 1, 'Mo': 1, 'Ta': 1, 'W': 1}, 'at'), ({'Mg': 97, 'Zn': 1, 'Y': 2}, 'at')]
            comps += [({a: 1, b: 2}, 'at') for a, b in zip(syms[::3], syms[1::3])]
            ids = sorted(want)[::7] + [i for i in ('mil:2.6.9.0(b)', 'mil:2.5.2.0(b)', 'mil:2.6.6.0(b)', 'mil:3.2.5.0(b)', 'mil:3.7.6.0(b1)', 'mil:3.8.1.0(b)', 'mil:7.3.2.0(c)', 'mil:4.2.1.0(b)') if i in want]
            ids += [i for i in sorted(want) if want[i]['tier'] == 'product' and i not in ids]
            nids = sorted(none_want)[::5] + ['wood:1', 'el:Ca']
            calls = ([dict(fn='elPrice', args=[s]) for s in syms + un_s] + [dict(fn='mixCost', args=[c, b]) for c, b in comps] + [dict(fn='matCost', args=[i]) for i in ids + ['mil:2.6.1.0(c)']]
                     + [dict(fn='partCost', args=[i, 3.7]) for i in ids] + [dict(fn='labelOf', args=[i]) for i in ids] + [dict(fn='tierText', args=[i]) for i in ids] + [dict(fn='noneWhy', args=[i]) for i in nids] + [dict(fn='withoutBase', args=[]), dict(fn='withCost', args=[]), dict(fn='indexOf', args=['beam', 'stiffness', 'cost']), dict(fn='indexOf', args=['vessel', 'fracture', 'cost']),
                        dict(fn='rank', args=['tie', 'strength', 'cost']), dict(fn='size', args=['tie', 'strength', 'el:Ti', dict(F=1e4, L=1.0)]), dict(fn='fmt', args=[1234.5, 123456.0])])
            res = harness(calls, tmp); it = iter(res)
            def nxt():
                r = next(it); n['js'] += 1
                if 'err' in r: bad.append('js: ' + r['err'][:300]); return None
                return r['ok']
            for s in syms + un_s:
                r = nxt()
                chk((r is None) == (s not in price) and (r is None or (near2(r['usd'], price[s]) and near2(r['inr'], price[s] * rate))), f'js elPrice {s}: {r}')
            for c, b in comps:
                r = nxt()
                mw = {s: x * (AW[s] if b == 'at' else 1.0) for s, x in c.items()}; T = sum(mw.values())
                pr = {s: v / T for s, v in mw.items() if s in price}
                if not pr: chk(r == dict(none=True, unpriced=sorted(c)), f'js mixCost {c}: {r}'); continue
                raw = sum(w * price[s] for s, w in pr.items())
                chk(r and near(r['raw'], raw, 1e-6) and near2(r['usd'], raw) and near2(r['inr'], raw * rate) and near(r['covered'], sum(pr.values()), 1e-9) and r['lower'] == (len(pr) < len(c))
                    and r['unpriced'] == sorted(s for s in c if s not in price) and r['est'] == sorted(s for s in pr if E[s]['kind'] != 'metal'), f'js mixCost {c} {b}: {r} vs {raw}')
            for i in ids + ['mil:2.6.1.0(c)']:
                r = nxt()
                w = want.get(i)
                chk((r is None) == (w is None) and (r is None or (near(r['raw'], w['raw'], 2e-6) and r['lower'] == w['lower'] and r['tier'] == w['tier'] and r['base'] == w.get('base') and r['unquantified'] == w.get('bare', [])
                                                                  and r['dear'] == w.get('dear', []) and r['additions'] == w.get('adds') and (r['comp'] is None) == (w['tier'] in ('comp', 'base', 'product')) and r['product'] == w.get('product') and r['baseProduct'] == w.get('bp'))), f'js matCost {i}: {r}')
            for i in ids:
                r = nxt()
                chk(r and near2(r['usd'], 3.7 * want[i]['raw']) and near2(r['inr'], 3.7 * want[i]['raw'] * rate) and r['lower'] == want[i]['lower'], f'js partCost {i}: {r}')
            for i in ids:                                            # the label that goes with the Estimate badge: product price, steel with a product-priced iron balance, or element prices
                r = nxt(); w = want[i]
                chk(r == (meta['label_product'] if w['tier'] == 'product' else meta['label_steel'] if w.get('bp') else meta['label']), f'js labelOf {i}: {r}')
            for i in ids:                                            # the tier in words: label of the tier, the base metal, what is left out
                r = nxt(); w = want[i]; t = (r or '').lower()
                okt = bool(r) and t.startswith(meta['tiers'][w['tier']].lower()) and '—' not in r
                if w['tier'] not in ('comp', 'product'): okt = okt and w['base'] in r
                if w['tier'] == 'product':
                    P = PR[w['product']]
                    okt = okt and f"Exhibit {P['exhibit']}" in r and str(V_YEAR) in r and P['trade_class'] in r and f"section {w['sec']}" in r and all(c_ in r for c_ in P['total']['cells']) and 'excludes U.S. import duties' in r and 'not a mill quote' in r
                okt = okt and (('priced as carbon steel' in r and 'not as scrap' in r) == bool(w.get('bp')))
                if w['tier'] in ('name', 'text'): okt = okt and all(f"{float(f'{100 * x:.2f}'):g} {s_}" in r for s_, x in w['comp'].items() if s_ != w['base']) and ('lower bound' in t) == w['lower'] and all(s_ in r for s_ in w['bare'])
                if w['tier'] == 'text': okt = okt and f"p. {w['st'][2]}" in r
                if w['tier'] == 'base': okt = okt and 'not priced' in t and ('lower bound:' in t) == w['lower'] and all(s_ in r for s_ in (w['adds'] or []))
                chk(okt, f'js tierText {i}: {r}')
            for i in nids:
                r = nxt(); chk(r == (meta['none_why_text'][none_want[i]] if i in none_want else ''), f'js noneWhy {i}: {r}')
            full = {i: sig2(w['raw']) for i, w in want.items() if not w['lower']}
            nb = sorted(i for i in full if want[i]['tier'] != 'base')
            r = nxt(); chk(r and r['n'] == len(nb) and r['baseOut'] == len(full) - len(nb) and r['same'] and sorted(r['ids']) == nb and r['left'] == len(full) - len(nb), 'js withoutBase: base-metal estimates taken out, the others kept')
            r = nxt()
            chk(r and r['n'] == len(full) and r['same'] and r['untouched'] and set(r['props']) == set(full) and all(near2(r['props'][i], want[i]['raw']) for i in full) and all(r['tiers'][i] == want[i]['tier'] for i in full)
                and r['byTier'] == dict(collections.Counter(want[i]['tier'] for i in full)) and all(r['srcs'][i] == ('census' if want[i]['tier'] == 'product' else 'usgs') for i in full)
                and all(('Exhibit ' + PR[want[i]['product']]['exhibit'] in r['locs'][i]) if want[i]['tier'] == 'product' else (('Exhibit 1c' in r['locs'][i]) == bool(want[i].get('bp'))) for i in full)
                and r['census'], 'js withCost: cost axis laid over engmat.json')
            r = nxt(); chk(r and r['e'] == dict(E=0.5, rho=-1, cost=-1), f'js indexOf cost: {r}')
            r = nxt(); chk(r and 'cost' not in r['e'] and r['noMass'], f'js indexOf cost on a no-mass index: {r}')
            r = nxt(); byid = {m['id']: m for m in ENG['materials']}
            if r is not None:
                def idx(i):
                    P = byid[i]['props']; g = lambda p: p['v'] if 'v' in p else math.sqrt(p['lo'] * p['hi'])
                    return g(P['sy']) / (g(P['rho']) * MAT[i]['usd_kg'])
                okr = all(i in full and 'sy' in byid[i]['props'] and 'rho' in byid[i]['props'] and near(v, idx(i), 1e-9) for i, _, v in r)
                chk(okr and len(r) == sum(1 for i in full if 'sy' in byid[i]['props'] and 'rho' in byid[i]['props']) and all(r[k][2] >= r[k + 1][2] for k in range(len(r) - 1)), 'js rank under the cost objective')
            r = nxt()
            if r is not None:
                P = byid['el:Ti']['props']; sy = P['sy'].get('lo', P['sy'].get('v')); rho = P['rho'].get('hi', P['rho'].get('v'))
                mass = rho * 1000 * 1e4 / (sy * 1e6) * 1.0
                chk(near(r['mass'], mass, 1e-9) and near(r['cost'], mass * MAT['el:Ti']['usd_kg'], 1e-9), f'js sizeComponent cost: {r}')
            r = nxt(); chk(r == ['$1,200', '₹1,20,000'], f'js fmt: {r}')
        finally:
            if tmp: shutil.rmtree(tmp)
    return bad, n


SERVED = json.load(open(DATA / 'cost.json'))
if __name__ == '__main__':
    bad, n = run_all(SERVED)
    if '--mutate' in sys.argv:
        if bad: print('FAIL: unmutated file has mismatches'); [print('  ', b) for b in bad[:20]]; sys.exit(1)
        E0 = SERVED['elements']
        def other_row(M, s, t): M['elements'][s]['row'] = copy.deepcopy(M['elements'][t]['row'])
        MUT = [
            ('Ti usd_kg x1.1', lambda M: M['elements']['Ti'].__setitem__('usd_kg', sig2(M['elements']['Ti']['usd_kg'] * 1.1))),
            ('Al usd_kg_raw as cents per kg', lambda M: M['elements']['Al'].__setitem__('usd_kg_raw', M['elements']['Al']['usd_kg_raw'] * 100)),
            ('Cu printed value changed', lambda M: M['elements']['Cu']['row'].__setitem__('value', '500')),
            ('Ni unit text changed', lambda M: M['elements']['Ni']['row'].__setitem__('unit', 'dollars per pound')),
            ('Zn record number shifted', lambda M: M['elements']['Zn']['row'].__setitem__('n', M['elements']['Zn']['row']['n'] - 1)),
            ('Zr takes the hafnium record', lambda M: other_row(M, 'Zr', 'Hf')),
            ('Ti takes the TiO2 pigment price', lambda M: M['elements']['Ti'].update(usd_kg_raw=3.2, usd_kg=3.2)),
            ('Mn read per metric ton instead of per metric ton unit', lambda M: M['elements']['Mn'].update(usd_kg_raw=0.0045, usd_kg=0.0045, kg_per_unit=1000.0)),
            ('W without the oxide factor', lambda M: M['elements']['W'].update(usd_kg_raw=38.0, usd_kg=38.0)),
            ('Pr formula Pr2O3', lambda M: M['elements']['Pr'].__setitem__('formula', 'Pr2O3')),
            ('Ta mass_fraction changed', lambda M: M['elements']['Ta'].__setitem__('mass_fraction', 0.9)),
            ('V served as a metal price', lambda M: (M['elements']['V'].update(kind='metal', estimate=False), M['meta']['n_by_kind'].update(metal=M['meta']['n_by_kind']['metal'] + 1, contained=M['meta']['n_by_kind']['contained'] - 1))),
            ('Nb estimate flag dropped', lambda M: M['elements']['Nb'].__setitem__('estimate', False)),
            ('Fe reason removed', lambda M: M['elements']['Fe'].pop('why')),
            ('Hg year 2025', lambda M: M['elements']['Hg'].__setitem__('year', 2025)),
            ('Mg year 2024', lambda M: M['elements']['Mg'].__setitem__('year', 2024)),
            ('Cs usgs_estimated flipped', lambda M: M['elements']['Cs'].__setitem__('usgs_estimated', not M['elements']['Cs']['usgs_estimated'])),
            ('Au inr_kg changed', lambda M: M['elements']['Au'].__setitem__('inr_kg', sig2(M['elements']['Au']['inr_kg'] * 1.2))),
            ('Mg alt usd_kg changed', lambda M: M['elements']['Mg']['alt'][0].__setitem__('usd_kg', 9.9)),
            ('an element without a record added (Ca)', lambda M: (M['elements'].__setitem__('Ca', copy.deepcopy(M['elements']['Cd'])), M['meta'].__setitem__('n_elements', M['meta']['n_elements'] + 1))),
            ('reason for absent Sr removed', lambda M: M['meta']['absent_why'].pop('Sr')),
            ('fx mean changed', lambda M: M['meta']['fx'].__setitem__('mean', round(M['meta']['fx']['mean'] + 1, 2))),
            ('fx n_obs changed', lambda M: M['meta']['fx'].__setitem__('n_obs', 261)),
            ('fx latest changed', lambda M: M['meta']['fx'].__setitem__('latest', 90.0)),
            ('note without the rate', lambda M: M['meta'].__setitem__('note', M['meta']['note'].replace(f"{M['meta']['fx']['mean']:.2f}", '80.00'))),
            ('label changed', lambda M: M['meta'].__setitem__('label', 'cost of the alloy')),
            ('sha256 pin changed', lambda M: M['meta']['sources']['usgs'].__setitem__('sha256', '0' * 64)),
            ('material usd_kg_raw changed', lambda M: M['materials']['tilit:1'].__setitem__('usd_kg_raw', M['materials']['tilit:1']['usd_kg_raw'] * 1.05)),
            ('material usd_kg changed', lambda M: M['materials']['el:Ti'].__setitem__('usd_kg', 99.0)),
            ('material lower_bound flipped', lambda M: M['materials']['tilit:2'].__setitem__('lower_bound', True)),
            ('estimate given to a record without composition', lambda M: M['materials'].__setitem__('mil:2.2.1.0(b)', copy.deepcopy(M['materials']['el:Fe']))),
            ('material removed', lambda M: M['materials'].pop('tilit:3')),
            ('est_els dropped', lambda M: next(d for d in M['materials'].values() if d.get('est_els')).pop('est_els')),
            # tiers of the MIL-HDBK-5J records without a composition
            ('wrong tier: 17-4PH served as a handbook sentence', lambda M: M['materials']['mil:2.6.9.0(b)'].__setitem__('tier', 'text')),
            ('wrong tier: a titanium alloy served as a base-metal estimate', lambda M: M['materials']['mil:5.4.1.0(b)'].__setitem__('tier', 'base')),
            ('17-4PH composition elements swapped (Cr 4, Ni 17), values recomputed', lambda M: recomp(M, 'mil:2.6.9.0(b)', {'Cr': 0.04, 'Ni': 0.17, 'Fe': 0.79})),
            ('15-5PH balance element changed to Ni, values recomputed', lambda M: recomp(M, 'mil:2.6.7.0(b)', {'Cr': 0.15, 'Fe': 0.05, 'Ni': 0.80})),
            ('9Ni-4Co-0.30C: carbon added to the composition', lambda M: recomp(M, 'mil:2.4.3.0(b)', {'Ni': 0.09, 'Co': 0.04, 'C': 0.003, 'Fe': 0.867})),
            ('9Ni-4Co-0.30C: folded carbon changed', lambda M: M['materials']['mil:2.4.3.0(b)']['folded'].__setitem__('C', 0.03)),
            ('AF1410: cobalt read as 1.4 percent, values recomputed', lambda M: recomp(M, 'mil:2.5.2.0(b)', {'Co': 0.014, 'Ni': 0.1, 'Cr': 0.02, 'Mo': 0.01, 'Fe': 0.856})),
            ('AF1410: sentence page shifted', lambda M: M['materials']['mil:2.5.2.0(b)']['src'].__setitem__('page', M['materials']['mil:2.5.2.0(b)']['src']['page'] + 1)),
            ('AF1410: quoted sentence altered', lambda M: M['materials']['mil:2.5.2.0(b)']['src'].__setitem__('quote', M['materials']['mil:2.5.2.0(b)']['src']['quote'].replace('14 percent', '4 percent'))),
            ('C17200: beryllium read as 19 percent, values recomputed', lambda M: recomp(M, 'mil:7.3.2.0(d)', {'Be': 0.19, 'Cu': 0.81})),
            ('Type 301 given the Type 302 sentence (18 Cr, 8 Ni), values recomputed', lambda M: recomp(M, 'mil:2.7.1.0(b)', {'Cr': 0.18, 'Ni': 0.08, 'Fe': 0.74})),
            ('PH13-8Mo: unquantified Mo dropped, served as a value', lambda M: (M['materials']['mil:2.6.6.0(b)'].pop('unquantified'), M['materials']['mil:2.6.6.0(b)'].__setitem__('lower_bound', False), fixcounts(M))),
            ('2026 demoted to a base-metal estimate', lambda M: (M['materials'].__setitem__('mil:3.2.5.0(b)', dict(copy.deepcopy(M['materials']['mil:3.2.1.0(b1)']))), fixcounts(M))),
            ('base-metal estimate given to a stainless (AM-350 at the iron price)', lambda M: give_base(M, 'mil:2.6.1.0(c)', 'Fe')),
            ('base-metal estimate given to a carbon steel at the scrap price', lambda M: give_base(M, 'mil:2.2.1.0(b)', 'Fe')),
            ('base-metal estimate given to a nickel alloy (Inconel 718 at the nickel price)', lambda M: give_base(M, 'mil:6.3.5.0(b)', 'Ni')),
            ('base-metal estimate given to a manganese bronze at the copper price', lambda M: give_base(M, 'mil:7.3.1.0(c)', 'Cu')),
            ('steel priced from the producer price index read as dollars per metric ton', lambda M: (M['materials']['mil:2.2.1.0(b)'].update(usd_kg=0.29, usd_kg_raw=0.29, inr_kg=sig2(0.29 * M['meta']['fx']['mean'])), M['materials']['mil:2.2.1.0(b)']['src'].__setitem__('loc', 'Producer price index, steel mill products'))),
            ('7075 base-metal estimate at the magnesium price', lambda M: (M['materials']['mil:3.7.6.0(b1)'].update(usd_kg_raw=M['elements']['Mg']['usd_kg_raw'], usd_kg=M['elements']['Mg']['usd_kg'], inr_kg=M['elements']['Mg']['inr_kg'], base='Mg'))),
            ('A201.0 (silver named): lower bound dropped, served as a value', lambda M: (M['materials']['mil:3.8.1.0(b)'].pop('dear'), M['materials']['mil:3.8.1.0(b)'].__setitem__('lower_bound', False), fixcounts(M))),
            ('2090 named additions altered (Li removed)', lambda M: (M['materials']['mil:3.2.6.0(b)'].update(additions=['Cu'], lower_bound=False), M['materials']['mil:3.2.6.0(b)'].pop('dear'), fixcounts(M))),
            ('dear factor changed', lambda M: M['meta'].__setitem__('dear_factor', 100)),
            ('reason for no estimate swapped (Inconel 718 as steel price)', lambda M: M['meta']['none_why'].__setitem__('mil:6.3.5.0(b)', 'steel_price')),
            ('steel product price said to come from USGS', lambda M: M['meta']['steel_price'].__setitem__('source', 'usgs')),
            # steel product prices (Census FT-900A): every wrong reading below is CONSISTENT (products, the product-tier records and the iron balance of every steel recomputed)
            ('carbon steel from Exhibit 1 (all steel, stainless included)', lambda M: set_product(M, 'carbon_steel', ex='1')),
            ('carbon steel from Exhibit 1b (stainless)', lambda M: set_product(M, 'carbon_steel', ex='1b')),
            ('carbon steel from Exhibit 1a and alloy steel from Exhibit 1c (swapped)', lambda M: (set_product(M, 'carbon_steel', ex='1a'), set_product(M, 'alloy_steel', ex='1c'))),
            ('alloy steel from Exhibit 1c (the carbon exhibit)', lambda M: set_product(M, 'alloy_steel', ex='1c')),
            ('carbon steel from the 2024 annual column', lambda M: set_product(M, 'carbon_steel', cols=(10, 11))),
            ('alloy steel from the December 2025 month column', lambda M: set_product(M, 'alloy_steel', cols=(0, 1))),
            ('alloy steel from the December 2024 month column', lambda M: set_product(M, 'alloy_steel', cols=(4, 5))),
            ('carbon steel: quantity and value columns swapped', lambda M: set_product(M, 'carbon_steel', cols=(9, 8))),
            ('carbon steel: semifinished products not left out', lambda M: set_product(M, 'carbon_steel', semis=False)),
            ('alloy steel: semifinished products not left out', lambda M: set_product(M, 'alloy_steel', semis=False)),
            ('carbon steel: only the blooms row left out', lambda M: set_product(M, 'carbon_steel', drop=1)),
            ('carbon steel: quantity read as short tons', lambda M: set_product(M, 'carbon_steel', kg_per_t=907.18474)),
            ('alloy steel: quantity read as long tons', lambda M: set_product(M, 'alloy_steel', kg_per_t=1016.0469088)),
            ('carbon steel: quantity read as pounds', lambda M: set_product(M, 'carbon_steel', kg_per_t=0.45359237)),
            ('alloy steel: quantity read as kilograms', lambda M: set_product(M, 'alloy_steel', kg_per_t=1.0)),
            ('carbon steel: value read as dollars, not thousand dollars', lambda M: set_product(M, 'carbon_steel', usd_per=1.0)),
            ('alloy steel: value read as million dollars', lambda M: set_product(M, 'alloy_steel', usd_per=1e6)),
            ('carbon steel: named total cells moved to the 2024 columns', lambda M: M['meta']['products']['carbon_steel']['total'].__setitem__('cells', ['L15', 'M15'])),
            ('alloy steel: named cell of the blooms row shifted by one row', lambda M: M['meta']['products']['alloy_steel']['excluded'][1].update(cells=['J19', 'K19'], row=19)),
            ('carbon steel: year labelled 2024', lambda M: M['meta']['products']['carbon_steel'].__setitem__('year', 2024)),
            ('carbon steel: total quantity changed', lambda M: M['meta']['products']['carbon_steel']['total'].__setitem__('quantity', M['meta']['products']['carbon_steel']['total']['quantity'] + 1000)),
            ('alloy steel: usd_kg rounded up', lambda M: M['meta']['products']['alloy_steel'].__setitem__('usd_kg', 1.7)),
            ('carbon steel: inr_kg changed', lambda M: M['meta']['products']['carbon_steel'].__setitem__('inr_kg', sig2(M['meta']['products']['carbon_steel']['inr_kg'] * 1.2))),
            ('alloy steel: alt (all products) changed', lambda M: M['meta']['products']['alloy_steel']['alt']['all_products'].__setitem__('usd_kg_raw', 1.5)),
            ('census sha256 pin changed', lambda M: M['meta']['sources']['census'].__setitem__('sha256', '0' * 64)),
            ('census pdf pin changed', lambda M: M['meta']['sources']['census'].__setitem__('pdf_sha256', '0' * 64)),
            ('note without the steel source', lambda M: M['meta'].__setitem__('note', M['meta']['note'].replace('Census FT-900A', 'USGS'))),
            ('steel label says element prices only', lambda M: M['meta'].__setitem__('label_steel', M['meta']['label'])),
            ('census report named for another month', lambda M: M['meta']['sources']['census'].__setitem__('report', 'FT-900A final report for November 2025')),
            ('product label claims a mill price', lambda M: M['meta'].__setitem__('label_product', 'mill price of the steel')),
            ('a third product added (stainless)', lambda M: M['meta']['products'].__setitem__('stainless_steel', copy.deepcopy(M['meta']['products']['alloy_steel']))),
            # which record gets a product price
            ('product price given to a stainless (AM-350)', lambda M: give_product(M, 'mil:2.6.1.0(c)', 'alloy_steel', '2.6')),
            ('product price given to a 17-4PH stainless in place of its composition estimate', lambda M: give_product(M, 'mil:2.6.9.0(b)', 'alloy_steel', '2.6')),
            ('product price given to AerMet 100 (high-alloy, section 2.5)', lambda M: give_product(M, 'milk:aermet100-annealhtto280ksi-bar', 'alloy_steel', '2.3')),
            ('product price given to Custom 465 (stainless, section 2.6)', lambda M: give_product(M, 'milk:custom465-h950-bar', 'alloy_steel', '2.3')),
            ('product price given to a nickel alloy (Inconel 718)', lambda M: give_product(M, 'mil:6.3.5.0(b)', 'alloy_steel', '2.3')),
            ('product price given to an aluminium alloy (7075) in place of the base-metal estimate', lambda M: give_product(M, 'mil:3.7.6.0(b1)', 'carbon_steel', '2.2')),
            ('product price given to 5Cr-Mo-V (intermediate alloy, section 2.4) in place of its lower bound', lambda M: give_product(M, 'mil:2.4.1.0(c)', 'alloy_steel', '2.3')),
            ('AISI 1025 served at the alloy steel price', lambda M: give_product(M, 'mil:2.2.1.0(b)', 'alloy_steel', '2.2')),
            ('a low-alloy table served at the carbon steel price', lambda M: give_product(M, 'mil:2.3.1.0(f1)', 'carbon_steel', '2.3')),
            ('D6AC served as a carbon steel of section 2.2', lambda M: give_product(M, 'milk:d6ac-1650fausbay-plate', 'carbon_steel', '2.2')),
            ('D6AC left without an estimate', lambda M: (M['materials'].pop('milk:d6ac-1700fausbay-forging'), M['meta']['none_why'].__setitem__('milk:d6ac-1700fausbay-forging', 'alloyed'), fixcounts(M))),
            ('AISI 1025 left without an estimate', lambda M: (M['materials'].pop('mil:2.2.1.0(b)'), M['meta']['none_why'].__setitem__('mil:2.2.1.0(b)', 'alloyed'), fixcounts(M))),
            ('D6AC placement page moved', lambda M: M['materials']['milk:d6ac-1650fausbay-plate']['src'].__setitem__('page', 70)),
            ('low-alloy table: section recorded as 2.2', lambda M: M['materials']['mil:2.3.1.0(c1)']['src'].__setitem__('section', '2.2')),
            ('product record marked as a lower bound', lambda M: (M['materials']['mil:2.3.1.0(g1)'].__setitem__('lower_bound', True), fixcounts(M))),
            ('product record: usd_kg changed', lambda M: M['materials']['mil:2.3.1.0(g2)'].__setitem__('usd_kg', 1.2)),
            # the iron balance of a steel
            ('17-4PH: iron balance at the scrap price (values recomputed)', lambda M: rebase(M, 'mil:2.6.9.0(b)', None)),
            ('every steel: iron balance at the scrap price (values recomputed)', lambda M: [rebase(M, i, None) for i, d in M['materials'].items() if d.get('base_product')]),
            ('AF1410: iron balance at the alloy steel price (values recomputed)', lambda M: rebase(M, 'mil:2.5.2.0(b)', 'alloy_steel')),
            ('every steel: iron balance at the alloy steel price, steel_base changed with it', lambda M: ([rebase(M, i, 'alloy_steel') for i, d in M['materials'].items() if d.get('base_product')], M['meta'].__setitem__('steel_base', 'alloy_steel'))),
            ('17-7PH: base_product flag dropped, value kept', lambda M: M['materials']['mil:2.6.10.0(b)'].pop('base_product')),
            ('the element iron given the carbon steel product price', lambda M: M['elements']['Fe'].update(usd_kg_raw=M['meta']['products']['carbon_steel']['usd_kg_raw'], usd_kg=M['meta']['products']['carbon_steel']['usd_kg'], inr_kg=M['meta']['products']['carbon_steel']['inr_kg'])),
            ('pure iron record priced as carbon steel', lambda M: M['materials']['el:Fe'].update(usd_kg_raw=M['meta']['products']['carbon_steel']['usd_kg_raw'], usd_kg=M['meta']['products']['carbon_steel']['usd_kg'], inr_kg=M['meta']['products']['carbon_steel']['inr_kg'])),
            ('copper-beryllium C17200 given a carbon steel base flag', lambda M: M['materials']['mil:7.3.2.0(d)'].__setitem__('base_product', 'carbon_steel')),
            ('n_by_tier changed', lambda M: M['meta']['n_by_tier'].__setitem__('base', M['meta']['n_by_tier']['base'] + 1)),
            ('tier label changed', lambda M: M['meta']['tiers'].__setitem__('base', 'cost of the alloy')),
            ('name locator moved to another table', lambda M: M['materials']['mil:2.6.9.0(b)']['src'].__setitem__('loc', 'Table 2.6.7.0(b), PDF p. 230')),
        ]
        def fixcounts(M):
            MT = M['materials']; byid = {m['id']: m for m in ENG['materials']}
            M['meta'].update(n_materials=len(MT), n_materials_full=sum(1 for d in MT.values() if not d['lower_bound']), n_materials_lower_bound=sum(1 for d in MT.values() if d['lower_bound']),
                             n_by_tier=dict(collections.Counter(d['tier'] for d in MT.values())), n_value_by_tier=dict(collections.Counter(d['tier'] for d in MT.values() if not d['lower_bound'])))
            ft = collections.defaultdict(collections.Counter)
            for m in ENG['materials']:
                d = MT.get(m['id']); ft[m['family']][(d['tier'] + ('_lower' if d['lower_bound'] else '')) if d else 'none'] += 1
            M['meta']['n_by_family_tier'] = {f: dict(c) for f, c in ft.items()}
        def px(M, d, x):
            # price of element x in the estimate d: the iron balance of a steel is priced as its base product
            return M['meta']['products'][d['base_product']]['usd_kg_raw'] if d.get('base_product') and x == d.get('base') else M['elements'][x]['usd_kg_raw']
        def set_product(M, key, ex=None, cols=(8, 9), semis=True, drop=2, kg_per_t=1000.0, usd_per=1000.0):
            # a consistent wrong reading of the FT-900A report: the product block rewritten from it, then every record that uses the product
            P = M['meta']['products'][key]; ex = ex or P['exhibit']; R = CEN[ex][1]; rate = M['meta']['fx']['mean']
            tot = next(k for k in R if k.lower().startswith('total')); semi = [k for k in R if k.lower().startswith(V_SEMI)][2 - drop:] if semis else []
            q = R[tot][cols[0]] - sum(R[k][cols[0]] for k in semi); v = R[tot][cols[1]] - sum(R[k][cols[1]] for k in semi)
            raw = v * usd_per / (q * kg_per_t)
            P.update(exhibit=ex, member=V_XLSX[ex], title=CEN[ex][0], quantity=q, value=v, usd_kg_raw=round(raw, 6), usd_kg=sig2(raw), inr_kg=sig2(raw * rate))
            P['total'].update(quantity=R[tot][cols[0]], value=R[tot][cols[1]])
            P['excluded'] = [x for x in P['excluded'] if x['label'] in semi]
            for x in P['excluded']: x.update(quantity=R[x['label']][cols[0]], value=R[x['label']][cols[1]])
            for d in M['materials'].values():
                if d.get('product') == key: d.update(usd_kg_raw=P['usd_kg_raw'], usd_kg=P['usd_kg'], inr_kg=P['inr_kg'])
                elif d.get('base_product') == key:
                    r_ = sum(w * px(M, d, x) for x, w in d['comp'].items() if x in M['elements'])
                    d.update(usd_kg_raw=round(r_, 6), usd_kg=sig2(r_), inr_kg=sig2(r_ * rate))
        def give_product(M, i, key, sec):
            P = M['meta']['products'][key]
            M['materials'][i] = dict(usd_kg=P['usd_kg'], usd_kg_raw=P['usd_kg_raw'], inr_kg=P['inr_kg'], covered=1.0, lower_bound=False, tier='product', base='Fe', product=key,
                                     src=dict(kind='product', loc='Table ' + i.split(':')[1] + ', PDF p. 1', section=sec, heading=M['meta']['steel_sections'].get(sec, {}).get('heading', 'STEELS'), placed=f'table of section {sec}'))
            M['meta']['none_why'].pop(i, None); fixcounts(M)
        def rebase(M, i, key):
            # the iron balance of one steel priced differently (None: scrap), values recomputed
            d = M['materials'][i]; rate = M['meta']['fx']['mean']
            if key: d['base_product'] = key
            else: d.pop('base_product', None)
            r_ = sum(w * px(M, d, x) for x, w in d['comp'].items() if x in M['elements'])
            d.update(usd_kg_raw=round(r_, 6), usd_kg=sig2(r_), inr_kg=sig2(r_ * rate))
        def recomp(M, i, comp):
            # a consistent wrong composition: every value recomputed from it
            d = M['materials'][i]; rate = M['meta']['fx']['mean']
            raw = sum(w * px(M, d, x) for x, w in comp.items() if x in M['elements'])
            un = sorted(x for x in comp if x not in M['elements'])
            d.update(comp=comp, usd_kg_raw=round(raw, 6), usd_kg=sig2(raw), inr_kg=sig2(raw * rate), covered=round(sum(w for x, w in comp.items() if x in M['elements']), 6))
            if un: d.update(unpriced=un, lower_bound=True)
            est = sorted(x for x in comp if x in M['elements'] and M['elements'][x]['estimate'])
            d.pop('est_els', None)
            if est: d['est_els'] = est
            fixcounts(M)
        def give_base(M, i, b):
            e = M['elements'][b]
            M['materials'][i] = dict(usd_kg=e['usd_kg'], usd_kg_raw=e['usd_kg_raw'], inr_kg=e['inr_kg'], covered=1.0, lower_bound=False, tier='base', base=b, src=dict(kind='base', loc='Table ' + i.split(':')[1] + ', PDF p. 1'))
            if e['estimate']: M['materials'][i]['est_els'] = [b]
            M['meta']['none_why'].pop(i, None); fixcounts(M)
        def wrong_row(s, phrase):
            # a consistent wrong choice: another price series of the same chapter, with every value and every material recomputed from it
            def f(M):
                e = M['elements'][s]; ch = e['row']['chapter']
                k = [k for k in SER if k[0] == ch and phrase in f'{k[1]} | {k[2]}']; assert len(k) == 1, (s, phrase, len(k))
                i, r = max(((i, r) for i, r in SER[k[0]] if number(r[cVA]) is not None), key=lambda t: int(t[1][cYR]))
                g, cur = grams_per_unit(r[cUN], r[cDE]); p = number(r[cVA]) * cur / (g / 1000.0); rate = M['meta']['fx']['mean']
                e['row'] = dict(n=i, chapter=r[cCH], commodity=r[cCO], detail=r[cDE], unit=r[cUN], value=r[cVA], notes=r[cNO])
                e.update(year=int(r[cYR]), usgs_estimated=r[cNO].lstrip().startswith('Estimated'), kg_per_unit=g / 1000.0, unit_used=r[cUN].strip(), usd_kg_raw=round(p, 6), usd_kg=sig2(p), inr_kg=sig2(p * rate))
                for m in ENG['materials']:
                    d = M['materials'].get(m['id'])
                    c = d and (m.get('comp') or d.get('comp') or {d['base']: 1.0})
                    if d and s in c and d.get('tier') != 'product':
                        raw = sum(w * px(M, d, x) for x, w in c.items() if x in M['elements'])
                        d.update(usd_kg_raw=round(raw, 6), usd_kg=sig2(raw), inr_kg=sig2(raw * rate))
            return f
        MUT += [('Ti consistently built from the TiO2 pigment row', wrong_row('Ti', 'TiO2 pigment')), ('Zr consistently built from the imported zircon row', wrong_row('Zr', 'Imported')),
                ('Y consistently built from the Y2O3 row', wrong_row('Y', 'Y2O3')), ('Re consistently built from the ammonium perrhenate row', wrong_row('Re', 'Ammonium perrhenate')),
                ('Mg consistently built from the European series', wrong_row('Mg', 'European free market')), ('Cu consistently built from the LME series', wrong_row('Cu', 'London Metal Exchange')),
                ('Cr (and every steel estimate) consistently built from the ferrochromium series', wrong_row('Cr', 'Ferrochromium')), ('Ni (and every steel estimate) consistently built from the per-pound series', wrong_row('Ni', 'Dollars per pound'))]
        res, miss = [], []
        for name, f in MUT:
            Mx = copy.deepcopy(SERVED); f(Mx); k = len(run_all(Mx, js=False)[0]); res.append(k > 0)
            print(f'  mutation {name}: {"caught" if k else "NOT CAUGHT"} ({k})')
            if not k: miss.append(name)
        # the browser functions must follow the served file: a changed price changes what they return
        Mx = copy.deepcopy(SERVED); Mx['elements']['Ti']['usd_kg_raw'] *= 2
        a = harness([dict(fn='mixCost', args=[{'Ti': 1}, 'at'])])[0]['ok']['raw']
        tmp = Path(tempfile.mkdtemp(prefix='costv_'))
        try:
            for f in ('elements.json', 'engmat.json'): (tmp / f).symlink_to(DATA / f)
            (tmp / 'cost.json').write_text(json.dumps(Mx)); b = harness([dict(fn='mixCost', args=[{'Ti': 1}, 'at'])], tmp)[0]['ok']['raw']
        finally: shutil.rmtree(tmp)
        ok = near(b, 2 * a, 1e-9); res.append(ok); print(f'  mutation js follows the served price: {"caught" if ok else "NOT CAUGHT"}')
        if miss or not all(res): print('FAIL: mutation test'); sys.exit(1)
        print(f'PASS: {len(res)} of {len(res)} mutations caught; unmutated file has zero mismatches'); sys.exit(0)
    out = dict(status='PASS' if not bad else 'FAIL', mismatches=len(bad), checks=n['checks'], elements=n['elements'], alt_series=n['alts'], materials=n['materials'], tier_name=n['tier_name'], tier_text=n['tier_text'], tier_base=n['tier_base'], tier_product=n['tier_product'], steel_products=n['products'], no_estimate_with_reason=len(SERVED['meta']['none_why']), js_calls=n['js'],
               fx_observations=SERVED['meta']['fx']['n_obs'], date=datetime.date.today().isoformat())
    (DATA / 'cost_verify.json').write_text(json.dumps(out, indent=1))
    if bad:
        print(f'FAIL: {len(bad)} mismatches'); [print('  ', b) for b in bad[:40]]; sys.exit(1)
    print(f"PASS: {n['elements']} element prices, {n['alts']} alternative series, {n['materials']} material estimates ({n['tier_name']} from alloy names, {n['tier_text']} from handbook sentences, {n['tier_base']} base-metal, {n['tier_product']} steel product price), {n['products']} steel product prices from the printed FT-900A report, {n['js']} browser-function calls, {n['checks']} checks, 0 mismatches")
