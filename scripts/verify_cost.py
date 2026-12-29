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
 * src/lib/cost.js (what the browser runs) is called through scripts/cost_harness.mjs and compared with this script's
   own arithmetic: element prices, compositions in atomic and mass fractions, lower bounds, part cost, the cost axis
   laid over engmat.json, the cost objective of the designer.
--mutate: every listed perturbation of cost.json (in memory) must be caught.

Writes public/data/cost_verify.json; exit 1 on any mismatch.  Run with python -I.
"""
import csv, json, sys, re, hashlib, copy, datetime, subprocess, tempfile, shutil, math, collections
from decimal import Decimal, ROUND_HALF_EVEN
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'public/data'
SHA = {'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv': '582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5',
       'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.xml': '0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a',
       'raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv': 'fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c'}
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


# ---- raw files
RAWBAD = []
for f, h in SHA.items():
    p = ROOT / f
    if not p.exists(): RAWBAD.append(f'raw file missing: {f} (run scripts/fetch_cost_raw.sh)')
    elif hashlib.sha256(p.read_bytes()).hexdigest() != h: RAWBAD.append(f'sha256 mismatch: {f}')
if RAWBAD:
    print('FAIL'); [print('  ', b) for b in RAWBAD]; sys.exit(1)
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
    chk(f"INR at {rate:.2f} per USD" in meta['note'] and 'USGS MCS 2026' in meta['note'] and '2025' in meta['note'] and 'current prices vary' in meta['note'] and '—' not in meta['note'], 'note text')
    chk(meta['label'] == LABEL, 'label text')
    for k, f in (('usgs', 'raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv'), ('fred', 'raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv')):
        chk(meta['sources'][k]['file'] == f and meta['sources'][k]['sha256'] == SHA[f], f'source pin {k}')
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
    # ---- D. materials
    want = {}
    for m in ENG['materials']:
        c = m.get('comp')
        if not c or not any(s in price for s in c): continue
        raw = sum(w * price[s] for s, w in c.items() if s in price)
        un = sorted(s for s in c if s not in price)
        want[m['id']] = (raw, sum(w for s, w in c.items() if s in price), un, sorted(s for s in c if s in price and E[s]['kind'] != 'metal'))
    chk(set(MAT) == set(want), f'materials: {sorted(set(MAT) ^ set(want))[:6]} differ (a record without composition has no estimate)')
    for i, (raw, cov, un, est) in want.items():
        d = MAT.get(i)
        if d is None: continue
        n['materials'] += 1
        chk(near(d['usd_kg_raw'], raw, 2e-6), f"{i}: usd_kg_raw {d['usd_kg_raw']} vs {raw}")
        chk(near2(d['usd_kg'], raw) and near2(d['inr_kg'], raw * rate), f"{i}: usd_kg / inr_kg {d['usd_kg']} {d['inr_kg']} vs {sig2(raw)} {sig2(raw * rate)}")
        chk(near(d['covered'], cov, 2e-6) and d['lower_bound'] == bool(un) and d.get('unpriced', []) == un and d.get('est_els', []) == est, f'{i}: coverage / lower bound / estimate elements')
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
            ids = sorted(want)[::7]
            calls = ([dict(fn='elPrice', args=[s]) for s in syms + un_s] + [dict(fn='mixCost', args=[c, b]) for c, b in comps] + [dict(fn='matCost', args=[i]) for i in ids + ['mil:2.2.1.0(b)']]
                     + [dict(fn='partCost', args=[i, 3.7]) for i in ids] + [dict(fn='withCost', args=[]), dict(fn='indexOf', args=['beam', 'stiffness', 'cost']), dict(fn='indexOf', args=['vessel', 'fracture', 'cost']),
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
            for i in ids + ['mil:2.2.1.0(b)']:
                r = nxt()
                chk((r is None) == (i not in want) and (r is None or (near(r['raw'], want[i][0], 2e-6) and r['lower'] == bool(want[i][2]))), f'js matCost {i}: {r}')
            for i in ids:
                r = nxt()
                chk(r and near2(r['usd'], 3.7 * want[i][0]) and near2(r['inr'], 3.7 * want[i][0] * rate), f'js partCost {i}: {r}')
            r = nxt(); full = {i: sig2(w[0]) for i, w in want.items() if not w[2]}
            chk(r and r['n'] == len(full) and r['same'] and r['untouched'] and set(r['props']) == set(full) and all(near2(r['props'][i], want[i][0]) for i in full), 'js withCost: cost axis laid over engmat.json')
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
        ]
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
                    if d and s in m.get('comp', {}):
                        raw = sum(w * M['elements'][x]['usd_kg_raw'] for x, w in m['comp'].items() if x in M['elements'])
                        d.update(usd_kg_raw=round(raw, 6), usd_kg=sig2(raw), inr_kg=sig2(raw * rate))
            return f
        MUT += [('Ti consistently built from the TiO2 pigment row', wrong_row('Ti', 'TiO2 pigment')), ('Zr consistently built from the imported zircon row', wrong_row('Zr', 'Imported')),
                ('Y consistently built from the Y2O3 row', wrong_row('Y', 'Y2O3')), ('Re consistently built from the ammonium perrhenate row', wrong_row('Re', 'Ammonium perrhenate')),
                ('Mg consistently built from the European series', wrong_row('Mg', 'European free market')), ('Cu consistently built from the LME series', wrong_row('Cu', 'London Metal Exchange'))]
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
    out = dict(status='PASS' if not bad else 'FAIL', mismatches=len(bad), checks=n['checks'], elements=n['elements'], alt_series=n['alts'], materials=n['materials'], js_calls=n['js'],
               fx_observations=SERVED['meta']['fx']['n_obs'], date=datetime.date.today().isoformat())
    (DATA / 'cost_verify.json').write_text(json.dumps(out, indent=1))
    if bad:
        print(f'FAIL: {len(bad)} mismatches'); [print('  ', b) for b in bad[:40]]; sys.exit(1)
    print(f"PASS: {n['elements']} element prices, {n['alts']} alternative series, {n['materials']} material estimates, {n['js']} browser-function calls, {n['checks']} checks, 0 mismatches")
